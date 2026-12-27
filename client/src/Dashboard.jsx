
import React, {
  useEffect,
  useState,
  useCallback,
  useRef
} from "react";

import {
  Trophy,
  Radio,
  Send,
  Search,
  UserRound,
  Tv,
  BarChart3
} from "lucide-react";

import "./App.css";
import AskMatch from "./AskMatch";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const MATCH_ID = "demo";

const playerPhotos = {
  "Virat Kohli": "/players/virat-kohli.jpg",
  "Suryakumar Yadav": "/players/suryakumar-yadav.jpg",
  "Rohit Sharma": "/players/rohit-sharma.jpg",
  "Hardik Pandya": "/players/hardik-pandya.jpg",
  "MS Dhoni": "/players/ms-dhoni.jpg"
};

function PlayerAvatar({ name, className = "player-avatar" }) {
  const [failed, setFailed] = useState(false);
  const photo = playerPhotos[name];

  return (
    <div className={className}>
      {photo && !failed ? (
        <img
          src={photo}
          alt={name || "Player"}
          onError={() => setFailed(true)}
        />
      ) : (
        <span>
          {name ? name.charAt(0).toUpperCase() : "🏏"}
        </span>
      )}
    </div>
  );
}

export default function Dashboard({ initialShowLogin = false }) {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const lastSeq = useRef(0);
  const [scorecard, setScorecard] = useState([]);
  const [summary, setSummary] = useState(null);
  const [chat, setChat] = useState([]);

  // PREDICTION + LEADERBOARD
  const [predictionBucket, setPredictionBucket] = useState("");
  const [predictionStatus, setPredictionStatus] = useState("");
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionSubmitted, setPredictionSubmitted] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);

  const [message, setMessage] = useState("");
  const [activeTab, setActiveTab] = useState("commentary");

  const [loading, setLoading] = useState(false);
  const [showLogin, setShowLogin] = useState(initialShowLogin);
  const [loginMode, setLoginMode] = useState("login");

  const [auth, setAuth] = useState({
    name: "",
    email: "",
    password: ""
  });

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem("krikbuzz_user")
      ) || null;
    } catch {
      return null;
    }
  });

  const token = localStorage.getItem("krikbuzz_token");

  // OPEN LOGIN
  useEffect(() => {
    if (initialShowLogin) {
      setShowLogin(true);
    }
  }, [initialShowLogin]);

  // LOAD LIVE DATA
  const loadData = useCallback(async () => {
    try {
      const matchesRes = await fetch(
        `${API_URL}/api/matches`
      );

      let latestMatch = null;

      if (matchesRes.ok) {
        const data = await matchesRes.json();

        const list = Array.isArray(data)
          ? data
          : data.matches || [];

        latestMatch = list.find(
          item => String(item.id) === MATCH_ID
        );

        if (latestMatch) {
          setMatch(latestMatch);
        }
      }

      const since = Math.max(
        0,
        Number(latestMatch?.latestSeq || 0) - 50
      );

      const [
        ballsRes,
        scoreRes,
        summaryRes,
        chatRes
      ] = await Promise.all([
        fetch(
          `${API_URL}/api/matches/${MATCH_ID}/balls?since=${since}`
        ),
        fetch(
          `${API_URL}/api/matches/${MATCH_ID}/scorecard`
        ),
        fetch(
          `${API_URL}/api/matches/${MATCH_ID}/innings-summary`
        ),
        fetch(
          `${API_URL}/api/matches/${MATCH_ID}/chat`
        ).catch(() => ({ ok: false }))
      ]);

      if (ballsRes.ok) {
        const data = await ballsRes.json();

        const list = Array.isArray(data)
          ? data
          : data.balls || [];

        setBalls(previous => {
          const merged = new Map([...previous, ...list].map(ball => [ball.seq, ball]));
          return [...merged.values()].sort((a, b) => a.seq - b.seq).slice(-300);
        });
      }

      if (scoreRes.ok) {
        const data = await scoreRes.json();

        setScorecard(
          Array.isArray(data)
            ? data
            : data.players || []
        );
      }

      if (summaryRes.ok) {
        setSummary(await summaryRes.json());
      }

      if (chatRes.ok) {
        const data = await chatRes.json();

        setChat(
          Array.isArray(data)
            ? data
            : data.messages || []
        );
      }

    } catch (error) {
      console.error("Live data error:", error.message);
    }
  }, []);

  // INITIAL LOAD
  useEffect(() => {
    loadData();
  }, [loadData]);

  // WEBSOCKET LIVE CONNECTION
  useEffect(() => {
    let socket;
    let reconnectTimer;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const address = API_URL.replace(/^http/, "ws");
      socket = new WebSocket(address + `/ws?matchId=${MATCH_ID}&since=${lastSeq.current}`);
      socket.onmessage = event => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "ball") {
            lastSeq.current = Math.max(lastSeq.current, data.seq);
            setBalls(previous => {
              const merged = new Map(previous.map(ball => [ball.seq, ball]));
              merged.set(data.seq, data.ball);
              return [...merged.values()].sort((a, b) => a.seq - b.seq).slice(-300);
            });
            if (data.stats) {
              setMatch(previous => previous ? {
                ...previous, ...data.stats, latestSeq: data.seq,
                ballsRemaining: Math.max(0, 120 - data.stats.legalBalls),
                runsNeeded: Math.max(0, (previous.target || 0) - data.stats.runs)
              } : previous);
            }
          } else if (data.type === "chat") {
            setChat(previous => previous.some(item => item.id === data.message.id)
              ? previous : [...previous, data.message].slice(-50));
          } else if (data.type === "commentary") {
            setBalls(previous => previous.map(ball => ball.seq === data.seq
              ? { ...ball, commentary: data.commentary } : ball));
          } else if (data.type === "innings" || data.type === "match-cycle") {
            loadData();
          } else if (data.type === "match-reset") {
            lastSeq.current = 0;
            setBalls([]);
            loadData();
          }
        } catch (error) {
          console.error("Live update error:", error);
        }
      };
      socket.onclose = () => {
        if (!stopped) reconnectTimer = setTimeout(connect, 1500);
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [loadData]);
  // AUTO REFRESH FALLBACK
  useEffect(() => {
    const timer = setInterval(loadData, 15000);

    return () => clearInterval(timer);
  }, [loadData]);

  // PREDICTION + LEADERBOARD
  const legalBalls = Number(match?.legalBalls ?? 0);
  const currentOver = Math.floor(legalBalls / 6);
  const nextOver = currentOver + 1 + (legalBalls % 6 ? 1 : 0);
  const predictionOpen =
    Boolean(match) &&
    nextOver <= 20 &&
    Number(match?.wickets ?? summary?.wickets ?? 0) < 10;

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/matches/${MATCH_ID}/leaderboard`
      );
      if (!res.ok) return;

      const data = await res.json();
      setLeaderboard(
        Array.isArray(data)
          ? data
          : data.leaderboard || data.rows || []
      );
    } catch (error) {
      console.error("Leaderboard error:", error.message);
    }
  }, []);

  useEffect(() => {
    loadLeaderboard();
    const timer = setInterval(loadLeaderboard, 30000);
    return () => clearInterval(timer);
  }, [loadLeaderboard]);

  useEffect(() => {
    setPredictionSubmitted(false);
    setPredictionBucket("");
    setPredictionStatus("");
  }, [nextOver, match?.innings]);

  const submitPrediction = async () => {
    if (!token) {
      setShowLogin(true);
      return;
    }

    if (!predictionBucket) {
      setPredictionStatus("आधी एक पर्याय निवडा.");
      return;
    }

    if (!predictionOpen) {
      setPredictionStatus("Prediction window सध्या बंद आहे.");
      return;
    }

    setPredictionLoading(true);

    try {
      const res = await fetch(
        `${API_URL}/api/matches/${MATCH_ID}/predictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            innings: Number(match?.innings || 1),
            over: nextOver,
            bucket: predictionBucket
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Prediction submit failed");
      }

      setPredictionSubmitted(true);
      setPredictionStatus("Prediction successfully submitted!");
      setPredictionBucket("");
      loadLeaderboard();
    } catch (error) {
      setPredictionStatus(error.message);
    } finally {
      setPredictionLoading(false);
    }
  };

  // SCORE
  const score = match?.score || "0/0";
  const overs = match?.overs || "0.0";
  const runRate = match?.runRate || "0.00";

  const target = Number(match?.target || 0);
  const runsNeeded = Number(match?.runsNeeded || 0);
  const ballsRemaining = Number(match?.ballsRemaining || 0);

  const requiredRate = ballsRemaining > 0
    ? (runsNeeded * 6 / ballsRemaining).toFixed(2)
    : "0.00";

  // BALLS
  const latestBall = balls.length
    ? balls[balls.length - 1]
    : null;

  const recentBalls = [...balls].slice(-6).reverse();

  const commentaryBalls = [...balls]
    .slice(-30)
    .reverse();

  const displayBall = ball => {
    if (ball.wicket) return "W";
    if (ball.extra_type === "wide") return "WD";
    if (ball.extra_type === "noball") return "NB";

    return ball.runs ?? 0;
  };

  // LOGIN / SIGNUP
  const handleAuth = async event => {
    event.preventDefault();
    setLoading(true);

    try {
      const endpoint =
        loginMode === "login" ? "login" : "signup";

      const payload = loginMode === "signup"
        ? auth
        : {
            email: auth.email,
            password: auth.password
          };

      const res = await fetch(
        `${API_URL}/api/auth/${endpoint}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error || "Authentication failed"
        );
      }

      localStorage.setItem(
        "krikbuzz_token",
        data.token
      );

      localStorage.setItem(
        "krikbuzz_user",
        JSON.stringify(data.user)
      );

      setUser(data.user);
      setShowLogin(false);

      setAuth({
        name: "",
        email: "",
        password: ""
      });

    } catch (error) {
      alert(error.message);
    } finally {
      setLoading(false);
    }
  };

  // LOGOUT
  const logout = () => {
    localStorage.removeItem("krikbuzz_token");
    localStorage.removeItem("krikbuzz_user");

    setUser(null);
  };

  // CHAT
  const sendMessage = async event => {
    event.preventDefault();

    if (!message.trim()) return;

    if (!token) {
      setShowLogin(true);
      return;
    }

    try {
      const res = await fetch(
        `${API_URL}/api/matches/${MATCH_ID}/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            text: message.trim()
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error || "Message could not be sent"
        );
      }

      setMessage("");
      loadData();

    } catch (error) {
      alert(error.message);
    }
  };

  return (
    <div className="app">

      {/* NAVBAR */}
      <header className="navbar">

        <div className="logo">
          KRIK<span>BUZZ</span><b>🏏</b>
        </div>

        <nav className="nav-links">
          <a className="active" href="#home">HOME</a>
          <a href="#scorecard">SCORECARD</a>
          <a href="#commentary">COMMENTARY</a>
          <a href="#fan-zone">FAN ZONE</a>
        </nav>

        <div className="nav-actions">

          <span className="live-nav">
            <i /> LIVE
          </span>

          <Search />
          <UserRound />

          {user ? (
            <button
              className="login-btn"
              onClick={logout}
            >
              LOGOUT
            </button>
          ) : (
            <button
              className="login-btn"
              onClick={() => setShowLogin(true)}
            >
              LOGIN
            </button>
          )}

          <button className="watch-btn">
            <Tv size={18} />
            WATCH LIVE
          </button>

        </div>
      </header>

      {/* DASHBOARD */}
      <main className="dashboard" id="home">

        <section className="main-column">

          {/* MATCH HERO */}
          <section className="hero">

            <div className="hero-content">

              <p className="match-type">
                INTERNATIONAL / T20
              </p>

              <div className="teams">

                <div className="team">
                  <img
                    className="team-flag"
                    src="https://flagcdn.com/w80/in.png"
                    alt="India"
                  />
                  <span>INDIA</span>
                </div>

                <span className="versus">VS</span>

                <div className="team">
                  <span>AUSTRALIA</span>
                  <img
                    className="team-flag"
                    src="https://flagcdn.com/w80/au.png"
                    alt="Australia"
                  />
                </div>

              </div>

              <p className="venue">
                📍 {match?.venue || "Wankhede Stadium, Mumbai"}
              </p>

              <span className="live-badge">
                ● {match?.status || "LIVE"}
              </span>

              <div className="hero-score">
                <h1>{score}</h1>

                <p>
                  OVERS {overs} • CURRENT INNINGS
                </p>
              </div>

            </div>
          </section>

          {/* STATS */}
          <section className="stats-card">

            <div>
              <span>RUN RATE</span>
              <strong>{runRate}</strong>
            </div>

            <div>
              <span>REQUIRED RATE</span>
              <strong className="orange">
                {requiredRate}
              </strong>
            </div>

            <div>
              <span>TARGET</span>
              <strong>{target}</strong>
            </div>

            <div>
              <span>RUNS NEEDED</span>
              <strong>{runsNeeded}</strong>
            </div>

            <div>
              <span>BALLS LEFT</span>
              <strong>{ballsRemaining}</strong>
            </div>

          </section>

          {/* LAST 6 BALLS */}
          <section className="last-balls panel">

            <div className="panel-heading">
              <h3>LAST 6 BALLS</h3>
              <span className="red-live">● LIVE</span>
            </div>

            <div className="ball-list">

              {recentBalls.length > 0 ? (
                recentBalls.map(ball => (
                  <span
                    key={ball.id || ball.seq}
                    className={`ball ${
                      ball.wicket
                        ? "wicket"
                        : ball.runs === 4 || ball.runs === 6
                          ? "boundary"
                          : ""
                    }`}
                  >
                    {displayBall(ball)}
                  </span>
                ))
              ) : (
                <span>Waiting for balls...</span>
              )}

            </div>
          </section>

          {/* COVERAGE */}
          <section
            className="coverage panel"
            id="commentary"
          >

            <div className="coverage-heading">

              <div>
                <span className="subheading">
                  MATCH COVERAGE
                </span>

                <h2>Live Match Centre</h2>
              </div>

              <span className="red-badge">
                ● LIVE
              </span>

            </div>

            <div className="tabs">

              <button
                className={
                  activeTab === "commentary" ? "selected" : ""
                }
                onClick={() => setActiveTab("commentary")}
              >
                <Radio size={18} />
                COMMENTARY
              </button>

              <button
                className={
                  activeTab === "scorecard" ? "selected" : ""
                }
                onClick={() => setActiveTab("scorecard")}
              >
                <Trophy size={18} />
                SCORECARD
              </button>

            </div>

            {activeTab === "commentary" ? (

              <div className="commentary-list">

                {commentaryBalls.length > 0 ? (
                  commentaryBalls.map(ball => (

                    <div
                      className="commentary-row"
                      key={ball.id || ball.seq}
                    >

                      <strong>
                        {ball.over_number}.{ball.ball_number}
                      </strong>

                      <span
                        className={`run-tag ${
                          ball.wicket ? "wicket-tag" : ""
                        }`}
                      >
                        {ball.wicket
                          ? "WICKET"
                          : displayBall(ball)}
                      </span>

                      <PlayerAvatar name={ball.batsman} />

                      <b>{ball.batsman || "Batter"}</b>

                      <p>
                        {ball.commentary || ball.text || "Ball completed."}
                      </p>

                      <span className="reaction">🔥</span>

                    </div>

                  ))
                ) : (
                  <p className="empty-message">
                    Waiting for live commentary...
                  </p>
                )}

              </div>

            ) : (

              <div
                className="scorecard-content"
                id="scorecard"
              >

                <h3>INDIA 🇮🇳 VS AUSTRALIA 🇦🇺</h3>

                <h1>{score}</h1>

                <p>Overs: {overs}</p>

                <div className="scorecard-table">

                  <div className="scorecard-heading">
                    <span>BATTER</span>
                    <span>RUNS</span>
                    <span>BALLS</span>
                    <span>4s</span>
                    <span>6s</span>
                    <span>SR</span>
                  </div>

                  {scorecard.length > 0 ? (
                    scorecard.map((player, index) => (
                      <div
                        className="scorecard-player"
                        key={player.batsman || index}
                      >
                        <span>{player.batsman}</span>
                        <b>{player.runs}</b>
                        <span>{player.balls}</span>
                        <span>{player.fours}</span>
                        <span>{player.sixes}</span>
                        <span>{player.strikeRate}</span>
                      </div>
                    ))
                  ) : (
                    <p>No scorecard data available.</p>
                  )}

                </div>
              </div>
            )}

          </section>

        </section>

        {/* SIDEBAR */}
        <aside className="sidebar">

          {/* LATEST UPDATE */}
          <section className="side-card latest">

            <div className="side-heading">
              <h3>LATEST UPDATE</h3>

              <span className="yellow-badge">
                ● LIVE
              </span>
            </div>

            <div className="latest-player">

              <PlayerAvatar
                name={latestBall?.batsman}
                className="player-photo"
              />

              <div>
                <small>LATEST BATTER</small>

                <h3>
                  {latestBall?.batsman || "Waiting..."}
                </h3>

                <p>
                  Over {latestBall
                    ? `${latestBall.over_number}.${latestBall.ball_number}`
                    : overs}
                </p>
              </div>

            </div>

            <div className="latest-comment">
              {latestBall?.commentary ||
                "Waiting for live commentary..."}
            </div>

          </section>

          {/* EXTRAS */}
          <section className="side-card extras">

            <h3>
              <BarChart3 />
              INNINGS EXTRAS
            </h3>

            {[
              ["Byes", summary?.byes],
              ["Leg Byes", summary?.legByes],
              ["Wides", summary?.wides],
              ["No Balls", summary?.noBalls]
            ].map(([label, value]) => (
              <div className="extra-row" key={label}>
                <span>{label}</span>
                <b>{value ?? 0}</b>
              </div>
            ))}

            <hr />

            <div className="extra-row">
              <span>Total Extras</span>
              <b className="cyan">
                {summary?.extras ?? 0}
              </b>
            </div>

            <div className="extra-row">
              <span>Wickets</span>
              <b className="red-text">
                {summary?.wickets ?? 0}
              </b>
            </div>

          </section>

          {summary?.lastInnings && (
            <section className="side-card">
              <h3>Innings {summary.lastInnings.innings} highlights</h3>
              <ul>
                {summary.lastInnings.highlights.map(line => <li key={line}>{line}</li>)}
              </ul>
            </section>
          )}

          {/* MATCH PREDICTION + LEADERBOARD */}
          <section className="side-card prediction-card" id="prediction">
            <div className="side-heading">
              <h3>🏏 MATCH PREDICTION</h3>
              <span className="yellow-badge">PLAY</span>
            </div>

            <p className="prediction-question">
              How many runs will India score in Over {nextOver}?
            </p>

            <div className="prediction-options">
              {["0-5", "6-10", "11+"].map(option => (
                <button
                  type="button"
                  key={option}
                  className={`prediction-option ${
                    predictionBucket === option ? "selected" : ""
                  }`}
                  disabled={!predictionOpen || predictionSubmitted || predictionLoading}
                  onClick={() => setPredictionBucket(option)}
                >
                  {option}
                  <small>RUNS</small>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="prediction-submit"
              onClick={submitPrediction}
              disabled={predictionLoading || predictionSubmitted || (!predictionOpen && Boolean(token))}
            >
              {predictionLoading
                ? "SUBMITTING..."
                : predictionSubmitted
                  ? "PREDICTION SUBMITTED"
                  : !token
                    ? "LOGIN TO PREDICT"
                    : predictionOpen
                      ? "SUBMIT PREDICTION"
                      : "WAIT FOR NEXT OVER"}
            </button>

            {predictionStatus && (
              <p className="prediction-status">{predictionStatus}</p>
            )}

            <p className="prediction-info">
              Exact answer = 10 points • Nearby answer = 3 points.
              <br />
              Prediction is accepted only before the next over starts.
            </p>

            <hr />

            <h3 className="leaderboard-title">🏆 TOP FANS LEADERBOARD</h3>

            {leaderboard.length > 0 ? (
              leaderboard.slice(0, 5).map((fan, index) => (
                <div className="leaderboard-row" key={fan.id || fan.userId || index}>
                  <span>
                    {index + 1}. {fan.name || fan.username || "Fan"}
                  </span>
                  <strong>{Number(fan.points || 0)} pts</strong>
                </div>
              ))
            ) : (
              <p className="empty-message">No predictions yet. Be the first!</p>
            )}
          </section>

          {/* FAN ZONE */}
          <section
            className="side-card fan-zone"
            id="fan-zone"
          >

            <div className="side-heading">
              <h3>FAN ZONE</h3>

              <span className="chat-badge">
                CHAT
              </span>
            </div>

            <div className="chat-messages">

              {chat.slice(-5).map((item, index) => (
                <div
                  className="chat-message"
                  key={item.id || index}
                >

                  <div className="chat-avatar">
                    {(item.name || "F")[0].toUpperCase()}
                  </div>

                  <div>
                    <b>{item.name || "Fan"}</b>
                    <p>{item.text}</p>
                  </div>

                </div>
              ))}

              {chat.length === 0 && (
                <p className="empty-message">
                  No messages yet. Be the first to chat!
                </p>
              )}

            </div>

            <form
              className="chat-form"
              onSubmit={sendMessage}
            >

              <input
                value={message}
                onChange={e => setMessage(e.target.value)}
                placeholder="Share your reaction..."
              />

              <button type="submit">
                <Send />
              </button>

            </form>

          </section>

          <AskMatch apiUrl={API_URL} matchId={MATCH_ID} />
        </aside>

      </main>

      {/* LOGIN POPUP */}
      {showLogin && (

        <div
          className="modal-overlay"
          onClick={() => setShowLogin(false)}
        >

          <div
            className="auth-modal"
            onClick={e => e.stopPropagation()}
          >

            <button
              className="modal-close"
              onClick={() => setShowLogin(false)}
            >
              ×
            </button>

            <div className="logo modal-logo">
              KRIK<span>BUZZ</span> 🏏
            </div>

            <h2>
              {loginMode === "login"
                ? "Welcome Back!"
                : "Create Account"}
            </h2>

            <p>
              Join the Krikbuzz live cricket community.
            </p>

            <div className="auth-tabs">

              <button
                type="button"
                className={
                  loginMode === "login" ? "selected" : ""
                }
                onClick={() => setLoginMode("login")}
              >
                LOGIN
              </button>

              <button
                type="button"
                className={
                  loginMode === "signup" ? "selected" : ""
                }
                onClick={() => setLoginMode("signup")}
              >
                SIGN UP
              </button>

            </div>

            <form onSubmit={handleAuth}>

              {loginMode === "signup" && (
                <input
                  required
                  placeholder="Your name"
                  value={auth.name}
                  onChange={e =>
                    setAuth({
                      ...auth,
                      name: e.target.value
                    })
                  }
                />
              )}

              <input
                required
                type="email"
                placeholder="Email address"
                value={auth.email}
                onChange={e =>
                  setAuth({
                    ...auth,
                    email: e.target.value
                  })
                }
              />

              <input
                required
                type="password"
                minLength={8}
                placeholder="Password (8 characters minimum)"
                value={auth.password}
                onChange={e =>
                  setAuth({
                    ...auth,
                    password: e.target.value
                  })
                }
              />

              <button
                className="auth-submit"
                disabled={loading}
                type="submit"
              >
                {loading
                  ? "PLEASE WAIT..."
                  : loginMode === "login"
                    ? "LOGIN"
                    : "CREATE ACCOUNT"}
              </button>

            </form>

          </div>

        </div>

      )}

    </div>
  );
}