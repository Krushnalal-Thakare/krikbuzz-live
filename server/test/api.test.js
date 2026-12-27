const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");

const port = 18581;
const base = `http://127.0.0.1:${port}`;
let server, directory, output = "";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "krikbuzz-test-"));
  server = spawn(process.execPath, ["--env-file=.env.example", "index.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, PORT: String(port), DB_FILE: path.join(directory, "test.db"), AI_API_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  server.stdout.on("data", chunk => { output += chunk; });
  server.stderr.on("data", chunk => { output += chunk; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + "/api/health")).ok) return; } catch {}
    if (server.exitCode !== null) break;
    await delay(100);
  }
  throw new Error("Server did not start: " + output);
});

after(async () => {
  if (server && server.exitCode === null) {
    const exit = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await exit;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("health, match list and stored ball contract", async () => {
  assert.deepEqual(await (await fetch(base + "/api/health")).json(), { status: "ok" });
  const matches = await (await fetch(base + "/api/matches")).json();
  assert.ok(matches.some(match => match.id === "demo"));
  const data = await (await fetch(base + "/api/matches/demo/balls?since=0")).json();
  assert.ok(Array.isArray(data.balls));
});

function nextBall(since) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${since}`);
    const timer = setTimeout(() => { socket.close(); reject(new Error("Ball timeout")); }, 7000);
    socket.on("error", error => { clearTimeout(timer); reject(error); });
    socket.on("message", bytes => {
      const data = JSON.parse(bytes);
      if (data.type !== "ball") return;
      clearTimeout(timer);
      socket.close();
      resolve({ ...data, received: Date.now() });
    });
  });
}

test("50 viewers receive the same ball and reconnect can replay it", async () => {
  const matches = await (await fetch(base + "/api/matches")).json();
  const since = matches.find(match => match.id === "demo").latestSeq;
  const balls = await Promise.all(Array.from({ length: 50 }, () => nextBall(since)));
  assert.ok(balls.every(ball => Number.isInteger(ball.seq) && ball.seq === balls[0].seq));
  const times = balls.map(ball => ball.received);
  assert.ok(Math.max(...times) - Math.min(...times) < 1000);
  const replay = await nextBall(balls[0].seq - 1);
  assert.equal(replay.seq, balls[0].seq);
});

test("unsupported questions do not invent statistics", async () => {
  const response = await fetch(base + "/api/matches/demo/ask", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "What will the weather be tomorrow?" })
  });
  assert.match((await response.json()).answer, /recorded match data/i);
});
