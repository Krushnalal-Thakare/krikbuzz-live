
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");
const http = require("http");
const WebSocket = require("ws");

dotenv.config();
const matchAI = require("./match-ai");

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT || 5000);
const JWT_SECRET = process.env.JWT_SECRET;
const MAX_OVERS = 20;
const MAX_BALLS = MAX_OVERS * 6;

if (!JWT_SECRET || JWT_SECRET.length < 24) {
  throw new Error("Set JWT_SECRET in server/.env (at least 24 characters).");
}

app.use(cors());
app.use(express.json({ limit: "30kb" }));

// DATABASE
const db = new Database(process.env.DB_FILE || "krikbuzz.db");

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan'
);

CREATE TABLE IF NOT EXISTS balls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  innings INTEGER NOT NULL,
  over_number INTEGER NOT NULL,
  ball_number INTEGER NOT NULL,
  batsman TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs INTEGER NOT NULL,
  wicket INTEGER NOT NULL DEFAULT 0,
  legal INTEGER NOT NULL DEFAULT 1,
  extra_type TEXT NOT NULL DEFAULT 'none',
  text TEXT NOT NULL,
  commentary TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(match_id, seq)
);

CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  match_id TEXT NOT NULL,
  innings INTEGER NOT NULL,
  over_number INTEGER NOT NULL,
  bucket TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  scored INTEGER NOT NULL DEFAULT 0,
  UNIQUE(user_id, match_id, innings, over_number),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  match_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id TEXT NOT NULL,
  innings INTEGER NOT NULL,
  highlights TEXT NOT NULL,
  PRIMARY KEY (match_id, innings)
);
`);

// ONE-TIME OVER NUMBER MIGRATION
const migrationId = "over_numbers_start_at_one_v1";

if (!db.prepare(
  "SELECT id FROM schema_migrations WHERE id = ?"
).get(migrationId)) {
  db.transaction(() => {
    db.prepare(`
      UPDATE balls SET over_number = over_number + 1
    `).run();

    db.prepare(`
      UPDATE predictions SET over_number = over_number + 1
    `).run();

    db.prepare(`
      INSERT INTO schema_migrations(id) VALUES(?)
    `).run(migrationId);
  })();
}

// MATCH DATA
const matches = [{
  id: "demo",
  team1: "India",
  team2: "Australia",
  status: "LIVE",
  venue: "Wankhede Stadium, Mumbai",
  target: 220,
  innings: 1,
  completed: false,
  batsmen: [
    "Virat Kohli",
    "Suryakumar Yadav",
    "Rohit Sharma",
    "Hardik Pandya"
  ],
  bowlers: [
    "Pat Cummins",
    "Mitchell Starc",
    "Adam Zampa"
  ]
}];

const sockets = new Map();
const chatRate = new Map();

const sim = {
  batter: 0,
  bowler: 0,
  innings: 1,
  lastOver: -1,
  running: true
};

const getMatch = id =>
  matches.find(m => String(m.id) === String(id));

const lastSeq = id =>
  db.prepare(`
    SELECT COALESCE(MAX(seq), 0) AS seq
    FROM balls WHERE match_id = ?
  `).get(id).seq;

// MATCH STATISTICS
function stats(id, innings) {
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(runs), 0) AS runs,
      COALESCE(SUM(wicket), 0) AS wickets,
      COALESCE(SUM(CASE WHEN legal = 1 THEN 1 ELSE 0 END), 0) AS legalBalls,
      COALESCE(SUM(CASE WHEN extra_type != 'none' THEN runs ELSE 0 END), 0) AS extras,
      COALESCE(SUM(CASE WHEN extra_type = 'wide' THEN runs ELSE 0 END), 0) AS wides,
      COALESCE(SUM(CASE WHEN extra_type = 'noball' THEN runs ELSE 0 END), 0) AS noBalls,
      COALESCE(SUM(CASE WHEN extra_type = 'bye' THEN runs ELSE 0 END), 0) AS byes,
      COALESCE(SUM(CASE WHEN extra_type = 'legbye' THEN runs ELSE 0 END), 0) AS legByes
    FROM balls
    WHERE match_id = ?
    AND (? IS NULL OR innings = ?)
  `).get(id, innings ?? null, innings ?? null);

  const overs =
    `${Math.floor(row.legalBalls / 6)}.${row.legalBalls % 6}`;

  return {
    ...row,
    overs,
    score: `${row.runs}/${row.wickets}`,
    runRate: row.legalBalls
      ? (row.runs * 6 / row.legalBalls).toFixed(2)
      : "0.00"
  };
}

function commentaryFor(b) {
  if (b.wicket) {
    return `WICKET! ${b.bowler} gets ${b.batsman}!`;
  }

  if (b.extra_type === "wide") {
    return `Wide from ${b.bowler}!`;
  }

  if (b.extra_type === "noball") {
    return `No ball by ${b.bowler}!`;
  }

  if (b.runs === 6) {
    return `SIX! ${b.batsman} launches it over the boundary!`;
  }

  if (b.runs === 4) {
    return `FOUR! Beautiful shot by ${b.batsman}!`;
  }

  if (b.runs === 0) {
    return `Dot ball! ${b.bowler} keeps the batter quiet.`;
  }

  return `${b.batsman} takes ${b.runs} run(s).`;
}

// WEBSOCKET BROADCAST
function broadcast(matchId, payload) {
  const group = sockets.get(matchId);
  if (!group) return;

  const data = JSON.stringify(payload);

  for (const ws of group) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
}

// SAVE BALL
function saveBall(matchId, data) {
  const seq = lastSeq(matchId) + 1;

  const b = {
    match_id: matchId,
    seq,
    innings: data.innings,
    over_number: data.overNumber,
    ball_number: data.ballNumber,
    batsman: data.batsman,
    bowler: data.bowler,
    runs: data.runs,
    wicket: data.wicket ? 1 : 0,
    legal: data.legal ? 1 : 0,
    extra_type: data.extraType || "none",
    text: data.text || "Ball completed."
  };

  b.commentary = commentaryFor(b);

  const result = db.prepare(`
    INSERT INTO balls (
      match_id, seq, innings, over_number, ball_number,
      batsman, bowler, runs, wicket, legal,
      extra_type, text, commentary
    )
    VALUES (
      @match_id, @seq, @innings, @over_number, @ball_number,
      @batsman, @bowler, @runs, @wicket, @legal,
      @extra_type, @text, @commentary
    )
  `).run(b);

  const saved = {
    ...b,
    id: Number(result.lastInsertRowid)
  };

  broadcast(matchId, {
    type: "ball",
    seq: saved.seq,
    ball: saved,
    stats: stats(matchId, data.innings)
  });

  // Publish immediately. AI commentary can arrive later without delaying a ball.
  if (matchAI.configured) {
    matchAI.commentary(saved).then(line => {
      const updated = db.prepare(
        "UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ? AND id = ?"
      ).run(line, matchId, saved.seq, saved.id);
      if (updated.changes) broadcast(matchId, {
        type: "commentary", seq: saved.seq, commentary: line
      });
    }).catch(() => { /* Keep the event-based commentary if inference fails. */ });
  }

  return saved;
}

// AUTHENTICATION
function auth(req, res, next) {
  const token = (req.headers.authorization || "")
    .replace(/^Bearer\s+/i, "");

  if (!token) {
    return res.status(401).json({
      error: "Authentication required"
    });
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({
      error: "Invalid or expired token"
    });
  }
}

function admin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({
      error: "Admin access required"
    });
  }
  next();
}

const tokenFor = user =>
  jwt.sign(user, JWT_SECRET, { expiresIn: "7d" });

// HEALTH
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// SIGNUP
app.post("/api/auth/signup", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (
      name.length < 2 ||
      name.length > 50 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 8
    ) {
      return res.status(400).json({
        error: "Enter valid name, email and password (8+ characters)."
      });
    }

    const role =
      process.env.ADMIN_EMAIL &&
      email === process.env.ADMIN_EMAIL.trim().toLowerCase()
        ? "admin"
        : "fan";

    const hash = await bcrypt.hash(password, 12);

    const info = db.prepare(`
      INSERT INTO users(name, email, password, role)
      VALUES(?, ?, ?, ?)
    `).run(name, email, hash, role);

    const user = {
      id: Number(info.lastInsertRowid),
      name,
      email,
      role
    };

    res.status(201).json({
      token: tokenFor(user),
      user
    });
  } catch (e) {
    const duplicate = e.code === "SQLITE_CONSTRAINT_UNIQUE";

    res.status(duplicate ? 409 : 500).json({
      error: duplicate ? "Email already registered" : "Signup failed"
    });
  }
});

// LOGIN
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    const row = db.prepare(
      "SELECT * FROM users WHERE email = ?"
    ).get(email);

    if (!row || !(await bcrypt.compare(password, row.password))) {
      return res.status(401).json({
        error: "Invalid email or password"
      });
    }

    const user = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role
    };

    res.json({
      token: tokenFor(user),
      user
    });
  } catch {
    res.status(500).json({ error: "Login failed" });
  }
});

// MATCHES
app.get("/api/matches", (_req, res) => {
  res.json(matches.map(m => {
    const s = stats(m.id, m.innings);

    return {
      ...m,
      ...s,
      latestSeq: lastSeq(m.id),
      ballsRemaining: Math.max(0, MAX_BALLS - s.legalBalls),
      runsNeeded: Math.max(0, m.target - s.runs),
      completed: m.completed,
      maxOvers: MAX_OVERS
    };
  }));
});

// BALL HISTORY
app.get("/api/matches/:id/balls", (req, res) => {
  if (!getMatch(req.params.id)) {
    return res.status(404).json({ error: "Match not found" });
  }

  const since = Math.max(0, Number(req.query.since) || 0);

  const balls = db.prepare(`
    SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC
  `).all(req.params.id, since);

  res.json({ balls });
});

// SCORECARD
app.get("/api/matches/:id/scorecard", (req, res) => {
  const m = getMatch(req.params.id);

  if (!m) {
    return res.status(404).json({ error: "Match not found" });
  }

  const rows = db.prepare(`
    SELECT
      batsman,
      SUM(runs) AS runs,
      SUM(CASE WHEN extra_type != 'wide' THEN 1 ELSE 0 END) AS balls,
      SUM(CASE WHEN runs = 4 AND extra_type = 'none' THEN 1 ELSE 0 END) AS fours,
      SUM(CASE WHEN runs = 6 AND extra_type = 'none' THEN 1 ELSE 0 END) AS sixes,
      SUM(wicket) AS dismissals
    FROM balls
    WHERE match_id = ? AND innings = ?
    GROUP BY batsman
    ORDER BY MIN(seq)
  `).all(req.params.id, m.innings);

  res.json(rows.map(x => ({
    ...x,
    out: x.dismissals > 0,
    strikeRate: x.balls
      ? (x.runs * 100 / x.balls).toFixed(2)
      : "0.00"
  })));
});

// INNINGS SUMMARY
app.get("/api/matches/:id/innings-summary", (req, res) => {
  const m = getMatch(req.params.id);

  if (!m) {
    return res.status(404).json({ error: "Match not found" });
  }

  const s = stats(m.id, m.innings);
  const last = db.prepare(`
    SELECT innings, highlights FROM innings_summaries
    WHERE match_id = ? ORDER BY innings DESC LIMIT 1
  `).get(m.id);

  res.json({
    byes: s.byes,
    legByes: s.legByes,
    wides: s.wides,
    noBalls: s.noBalls,
    extras: s.extras,
    total: s.runs,
    wickets: s.wickets,
    lastInnings: last ? { innings: last.innings, highlights: JSON.parse(last.highlights) } : null
  });
});

// MANUAL BALL API
app.post("/api/matches/:id/balls", auth, admin, (req, res) => {
  const m = getMatch(req.params.id);

  if (!m || m.completed) {
    return res.status(404).json({ error: "Active match not found" });
  }

  const {
    batsman,
    bowler,
    runs,
    text,
    wicket,
    legal = true,
    extraType = "none"
  } = req.body;

  if (
    !batsman ||
    !Number.isInteger(Number(runs)) ||
    Number(runs) < 0 ||
    Number(runs) > 7 ||
    !text
  ) {
    return res.status(400).json({ error: "Invalid ball data" });
  }

  const s = stats(m.id, m.innings);

  if (s.legalBalls >= MAX_BALLS || s.wickets >= 10) {
    return res.status(409).json({ error: "Innings completed" });
  }

  const over = Math.floor(s.legalBalls / 6) + 1;
  const ball = (s.legalBalls % 6) + 1;

  const saved = saveBall(m.id, {
    innings: m.innings,
    overNumber: over,
    ballNumber: ball,
    batsman,
    bowler: bowler || "Unknown",
    runs: Number(runs),
    wicket,
    legal: !!legal,
    text,
    extraType
  });

  res.status(201).json(saved);
});

// PREDICTION SCORING
function scoreOver(matchId, innings, over) {
  const total = db.prepare(`
    SELECT COALESCE(SUM(runs), 0) AS runs
    FROM balls
    WHERE match_id = ?
    AND innings = ?
    AND over_number = ?
  `).get(matchId, innings, over).runs;

  const actual =
    total <= 5 ? "0-5" :
    total <= 10 ? "6-10" :
    "11+";

  const order = ["0-5", "6-10", "11+"];

  const rows = db.prepare(`
    SELECT id, bucket
    FROM predictions
    WHERE match_id = ?
    AND innings = ?
    AND over_number = ?
    AND scored = 0
  `).all(matchId, innings, over);

  const update = db.prepare(`
    UPDATE predictions
    SET points = ?, scored = 1
    WHERE id = ?
  `);

  db.transaction(() => {
    for (const p of rows) {
      const predictionIndex = order.indexOf(p.bucket);
      const actualIndex = order.indexOf(actual);

      const points =
        predictionIndex === actualIndex
          ? 10
          : Math.abs(predictionIndex - actualIndex) === 1
            ? 3
            : 0;

      update.run(points, p.id);
    }
  })();
}

// CREATE PREDICTION
app.post("/api/matches/:id/predictions", auth, (req, res) => {
  const m = getMatch(req.params.id);

  if (!m || m.completed) {
    return res.status(404).json({ error: "Match not active" });
  }

  const { innings, over, bucket } = req.body;
  const valid = ["0-5", "6-10", "11+"];
  const s = stats(m.id, m.innings);
  const currentOver = Math.floor(s.legalBalls / 6);

  if (
    !Number.isInteger(innings) ||
    !Number.isInteger(over) ||
    !valid.includes(bucket)
  ) {
    return res.status(400).json({ error: "Invalid prediction" });
  }

  if (
    innings !== m.innings ||
    over !== currentOver + 1 + (s.legalBalls % 6 ? 1 : 0) ||
    over > MAX_OVERS ||
    s.legalBalls >= MAX_BALLS ||
    s.wickets >= 10
  ) {
    return res.status(409).json({
      error: "Predictions open only before the next over starts"
    });
  }

  try {
    const r = db.prepare(`
      INSERT INTO predictions(
        user_id, match_id, innings, over_number, bucket
      )
      VALUES(?, ?, ?, ?, ?)
    `).run(req.user.id, m.id, innings, over, bucket);

    res.status(201).json({
      id: Number(r.lastInsertRowid),
      message: "Prediction saved"
    });
  } catch {
    res.status(409).json({
      error: "You already predicted for this over"
    });
  }
});

// LEADERBOARD
app.get("/api/matches/:id/leaderboard", (req, res) => {
  if (!getMatch(req.params.id)) {
    return res.status(404).json({ error: "Match not found" });
  }

  const rows = db.prepare(`
    SELECT
      u.id,
      u.name,
      COALESCE(SUM(p.points), 0) AS points,
      COUNT(p.id) AS predictions
    FROM predictions p
    JOIN users u ON u.id = p.user_id
    WHERE p.match_id = ?
    GROUP BY u.id
    ORDER BY points DESC, u.name
    LIMIT 50
  `).all(req.params.id);

  res.json(rows);
});

// BASIC MODERATION
function moderate(text) {
  const blocked = [
    "kill yourself",
    "racial slur",
    "threaten you"
  ];

  const normalized = text.toLowerCase();

  return blocked.some(word => normalized.includes(word));
}

// GET CHAT
app.get("/api/matches/:id/chat", (req, res) => {
  if (!getMatch(req.params.id)) {
    return res.status(404).json({ error: "Match not found" });
  }

  const messages = db.prepare(`
    SELECT id, name, text, created_at AS createdAt
    FROM chats
    WHERE match_id = ?
    ORDER BY id DESC
    LIMIT 50
  `).all(req.params.id).reverse();

  res.json(messages);
});

// SEND CHAT
app.post("/api/matches/:id/chat", auth, async (req, res) => {
  const m = getMatch(req.params.id);

  if (!m) {
    return res.status(404).json({ error: "Match not found" });
  }

  const text = String(req.body.text || "").trim();

  if (!text || text.length > 300) {
    return res.status(400).json({
      error: "Message must be 1-300 characters"
    });
  }

  if (moderate(text)) {
    return res.status(422).json({
      error: "Message blocked by moderation"
    });
  }

  const now = Date.now();

  const previous = (chatRate.get(req.user.id) || [])
    .filter(time => now - time < 10000);

  if (previous.length >= 5) {
    return res.status(429).json({
      error: "Maximum 5 messages per 10 seconds"
    });
  }

  previous.push(now);
  chatRate.set(req.user.id, previous);

  if (matchAI.configured) {
    try {
      if (await matchAI.isAbuse(text)) {
        return res.status(422).json({ error: "Message blocked by moderation" });
      }
    } catch {
      return res.status(503).json({ error: "Moderation is temporarily unavailable" });
    }
  }

  const user = db.prepare(
    "SELECT name FROM users WHERE id = ?"
  ).get(req.user.id);

  const result = db.prepare(`
    INSERT INTO chats(user_id, match_id, name, text)
    VALUES(?, ?, ?, ?)
  `).run(req.user.id, m.id, user.name, text);

  const message = {
    id: Number(result.lastInsertRowid),
    name: user.name,
    text,
    createdAt: new Date().toISOString()
  };

  broadcast(m.id, {
    type: "chat",
    message
  });

  res.status(201).json(message);
});

// ASK THE MATCH
app.post("/api/matches/:id/ask", async (req, res) => {
  const m = getMatch(req.params.id);

  if (!m) {
    return res.status(404).json({ error: "Match not found" });
  }

  const q = String(req.body.question || "").toLowerCase().trim();

  if (!q) {
    return res.status(400).json({ error: "Question required" });
  }

  const s = stats(m.id, m.innings);
  if (matchAI.configured) {
    const top = db.prepare(`
      SELECT batsman, SUM(runs) AS runs FROM balls
      WHERE match_id = ? AND innings = ? AND extra_type NOT IN ('wide', 'bye', 'legbye')
      GROUP BY batsman ORDER BY runs DESC, batsman LIMIT 1
    `).get(m.id, m.innings);
    const facts = [
      { id: "score", text: `Current score: ${s.score} in ${s.overs} overs.` },
      { id: "rate", text: `The current run rate is ${s.runRate}.` },
      { id: "wickets", text: `${s.wickets} wickets have fallen.` }
    ];
    if (top) facts.push({ id: "top", text: `${top.batsman} leads with ${top.runs} runs.` });
    try {
      const selected = await matchAI.selectFacts(q, facts);
      return res.json({
        answer: selected.join(" ") || "The stored match data cannot answer that question.",
        source: "stored-match-data"
      });
    } catch { /* Use the supported local questions when inference is unavailable. */ }
  }
  let answer;

  if (q.includes("top scorer") || q.includes("highest scorer")) {
    const top = db.prepare(`
      SELECT batsman, SUM(runs) AS runs
      FROM balls
      WHERE match_id = ? AND innings = ?
      GROUP BY batsman
      ORDER BY runs DESC
      LIMIT 1
    `).get(m.id, m.innings);

    answer = top
      ? `${top.batsman} leads with ${top.runs} runs.`
      : "No batting data is available yet.";

  } else if (q.includes("run rate")) {
    answer = `The current run rate is ${s.runRate}.`;

  } else if (q.includes("wicket")) {
    answer = `${s.wickets} wickets have fallen.`;

  } else if (q.includes("over")) {
    answer = `Current score is ${s.score} after ${s.overs} overs.`;

  } else if (q.includes("score") || q.includes("india")) {
    answer = `Current score: ${s.score} in ${s.overs} overs.`;

  } else {
    answer = "I can answer questions about score, overs, run rate, wickets and top scorer using recorded match data.";
  }

  res.json({
    answer,
    source: "stored-match-data"
  });
});

// RESET T20 MATCH
app.post("/api/matches/:id/reset", auth, admin, (req, res) => {
  const m = getMatch(req.params.id);

  if (!m) {
    return res.status(404).json({
      error: "Match not found"
    });
  }

  try {
    db.transaction(() => {
      // Preserve old match data by assigning it to an archive ID.
      const archiveId = `demo-archive-${Date.now()}`;

      db.prepare(`
        UPDATE balls SET match_id = ? WHERE match_id = ?
      `).run(archiveId, m.id);

      db.prepare(`
        UPDATE predictions SET match_id = ? WHERE match_id = ?
      `).run(archiveId, m.id);

      db.prepare(`
        UPDATE chats SET match_id = ? WHERE match_id = ?
      `).run(archiveId, m.id);

      db.prepare(
        "UPDATE innings_summaries SET match_id = ? WHERE match_id = ?"
      ).run(archiveId, m.id);
    })();

    // Reset in-memory match
    m.target = 220;
    m.innings = 1;
    m.completed = false;
    m.status = "LIVE";

    sim.batter = 0;
    sim.bowler = 0;
    sim.innings = 1;
    sim.lastOver = -1;
    sim.running = false;

    broadcast(m.id, {
      type: "match-reset",
      innings: 1,
      target: 220
    });

    res.json({
      success: true,
      message: "New T20 match created",
      score: "0/0",
      overs: "0.0",
      innings: 1,
      target: 220
    });

  } catch (error) {
    console.error("Reset error:", error);

    res.status(500).json({
      error: "Match reset failed"
    });
  }
});

// ADMIN SIMULATOR CONTROL
app.post("/api/matches/:id/simulate", auth, admin, (req, res) => {
  const m = getMatch(req.params.id);

  if (!m || m.completed) {
    return res.status(404).json({ error: "Match not available" });
  }

  sim.running = true;

  res.json({
    message: "Simulator is running",
    matchId: req.params.id
  });
});

// CURRENT USER
app.get("/api/me", auth, (req, res) => {
  res.json({ user: req.user });
});

// WEBSOCKET SERVER
const wss = new WebSocket.Server({
  noServer: true
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, ws => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, "http://localhost");

  const id = url.searchParams.get("matchId") || "demo";
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0);

  if (!getMatch(id)) {
    ws.close(1008, "Unknown match");
    return;
  }

  if (!sockets.has(id)) {
    sockets.set(id, new Set());
  }

  const group = sockets.get(id);
  group.add(ws);

  ws.send(JSON.stringify({
    type: "connected",
    matchId: id,
    latestSeq: lastSeq(id)
  }));

  const missed = db.prepare(`
    SELECT *
    FROM balls
    WHERE match_id = ? AND seq > ?
    ORDER BY seq ASC
  `).all(id, since);

  for (const ball of missed) {
    if (ws.readyState !== WebSocket.OPEN) break;

    ws.send(JSON.stringify({
      type: "ball",
      seq: ball.seq,
      ball
    }));
  }

  ws.on("close", () => {
    group.delete(ws);

    if (group.size === 0) {
      sockets.delete(id);
    }
  });
});

// T20 INNINGS RESET
function saveInningsHighlights(m) {
  const s = stats(m.id, m.innings);
  const boundaries = db.prepare(`
    SELECT COUNT(*) AS count FROM balls
    WHERE match_id = ? AND innings = ? AND extra_type = 'none' AND runs IN (4, 6)
  `).get(m.id, m.innings).count;
  const top = db.prepare(`
    SELECT batsman, SUM(runs) AS runs FROM balls
    WHERE match_id = ? AND innings = ? AND extra_type = 'none'
    GROUP BY batsman ORDER BY runs DESC, batsman LIMIT 1
  `).get(m.id, m.innings);
  const facts = [
    { id: "score", text: `The innings ended at ${s.score} after ${s.overs} overs.` },
    { id: "boundaries", text: `The batting side hit ${boundaries} boundaries.` },
    { id: "rate", text: `The run rate was ${s.runRate}.` }
  ];
  if (top) facts.push({ id: "top", text: `${top.batsman} scored ${top.runs} runs.` });
  const update = db.prepare(`
    INSERT INTO innings_summaries(match_id, innings, highlights) VALUES (?, ?, ?)
    ON CONFLICT(match_id, innings) DO UPDATE SET highlights = excluded.highlights
  `);
  const id = m.id, innings = m.innings;
  update.run(id, innings, JSON.stringify(facts.map(fact => fact.text)));
  if (matchAI.configured) {
    matchAI.selectFacts("Choose the three most informative innings highlights.", facts)
      .then(lines => {
        if (lines.length === 3) update.run(id, innings, JSON.stringify(lines));
      }).catch(() => {});
  }
}

function startSecondInnings(m, firstInningsRuns) {
  saveInningsHighlights(m);
  m.target = firstInningsRuns + 1;
  m.innings += 1;

  sim.innings = m.innings;
  sim.batter = 0;
  sim.bowler = 0;
  sim.lastOver = -1;

  broadcast(m.id, {
    type: "innings",
    innings: m.innings,
    target: m.target
  });

  console.log("Second innings started. Target:", m.target);
}

function startNextMatch(m, result) {
  saveInningsHighlights(m);
  m.innings += 1;
  m.target = null;
  m.completed = false;
  m.status = "LIVE";
  sim.innings = m.innings;
  sim.batter = 0;
  sim.bowler = 0;
  sim.lastOver = -1;
  broadcast(m.id, { type: "match-cycle", innings: m.innings, result });
}

// SIMULATOR
function simulateBall() {
  const m = getMatch("demo");

  if (!m || !sim.running || m.completed) return;

  let s = stats(m.id, m.innings);

  // CHECK INNINGS END
  if (s.legalBalls >= MAX_BALLS || s.wickets >= 10) {
    const completedOver = Math.ceil(s.legalBalls / 6);

    if (completedOver > 0) {
      scoreOver(m.id, m.innings, completedOver);
    }

    if (m.innings % 2 === 1) {
      startSecondInnings(m, s.runs);
      return;
    }

    // SECOND INNINGS FINISHED
    let result = "Match tied";

    const firstScore = m.target - 1;

    if (s.runs >= m.target) {
      result = `${m.team2} won the match`;
    } else if (s.runs < firstScore) {
      result = `${m.team1} won the match`;
    }

    startNextMatch(m, result);
    return;
  }

  // STOP SECOND INNINGS IF TARGET REACHED
  if (m.innings % 2 === 0 && s.runs >= m.target) {
    scoreOver(m.id, m.innings, Math.ceil(s.legalBalls / 6));
    const result = `${m.team2} won the match`;
    startNextMatch(m, result);

    console.log("T20 MATCH COMPLETED:", result);
    return;
  }

  const over = Math.floor(s.legalBalls / 6) + 1;
  const ballNo = (s.legalBalls % 6) + 1;

  // SCORE PREVIOUS OVER
  if (sim.lastOver !== -1 && over !== sim.lastOver) {
    scoreOver(m.id, m.innings, sim.lastOver);
  }

  sim.lastOver = over;

  const values = [0, 1, 1, 2, 1, 4, 0, 6, 2, 1];

  const sampledRuns = values[
    Math.floor(Math.random() * values.length)
  ];

  const wicket = Math.random() < 0.035;
  const runs = wicket ? 0 : sampledRuns;

  const batter = m.batsmen[
    sim.batter % m.batsmen.length
  ];

  const bowler = m.bowlers[
    sim.bowler % m.bowlers.length
  ];

  saveBall(m.id, {
    innings: m.innings,
    overNumber: over,
    ballNumber: ballNo,
    batsman: batter,
    bowler,
    runs,
    wicket,
    legal: true,
    text: wicket
      ? "Wicket falls!"
      : runs === 6
        ? "Huge six!"
        : runs === 4
          ? "Beautiful boundary!"
          : runs === 0
            ? "Dot ball."
            : `${runs} run(s) taken.`
  });

  if (wicket) {
    sim.batter =
      (sim.batter + 1) % m.batsmen.length;
  }

  if (ballNo === 6) {
    scoreOver(m.id, m.innings, over);
    sim.bowler =
      (sim.bowler + 1) % m.bowlers.length;
  }
}

// START SERVER
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  console.log("Krikbuzz Live T20 Simulator Ready!");

  const latest = db.prepare(
    "SELECT innings FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1"
  ).get("demo");
  const m = getMatch("demo");
  if (latest) {
    m.innings = latest.innings;
    sim.innings = latest.innings;
    if (m.innings % 2 === 0) {
      m.target = stats(m.id, m.innings - 1).runs + 1;
    }
    const current = stats(m.id, m.innings);
    sim.lastOver = current.legalBalls ? Math.ceil(current.legalBalls / 6) : -1;
    sim.batter = current.wickets % m.batsmen.length;
    sim.bowler = Math.floor(current.legalBalls / 6) % m.bowlers.length;
  }
  sim.running = true;
  setInterval(simulateBall, 2500);
});