
import React, { useEffect, useState } from "react";
import {
  Radio,
  Trophy,
  MessageCircle,
  BarChart3,
  Zap,
  ArrowRight,
  Play,
  Users,
  UserRound
} from "lucide-react";
import "./App.css";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const players = [
  { name: "VIRAT KOHLI", image: "/players/virat-kohli.jpg" },
  { name: "ROHIT SHARMA", image: "/players/rohit-sharma.jpg" },
  { name: "SURYAKUMAR YADAV", image: "/players/suryakumar-yadav.jpg" },
  { name: "HARDIK PANDYA", image: "/players/hardik-pandya.jpg" }
];

const features = [
  {
    icon: Radio,
    title: "LIVE SCORES",
    description: "Follow every run, wicket and over in real time.",
    color: "#ff4968"
  },
  {
    icon: MessageCircle,
    title: "LIVE COMMENTARY",
    description: "Ball-by-ball commentary and match updates.",
    color: "#16aaff"
  },
  {
    icon: BarChart3,
    title: "MATCH STATS",
    description: "Detailed scorecards and player statistics.",
    color: "#13d99a"
  },
  {
    icon: Trophy,
    title: "PLAYER PROFILES",
    description: "Explore player information and performances.",
    color: "#ffbd35"
  },
  {
    icon: Users,
    title: "FAN ZONE",
    description: "Chat and share cricket excitement with fans.",
    color: "#a875ff"
  },
  {
    icon: Zap,
    title: "FAST UPDATES",
    description: "Stay updated with every match moment.",
    color: "#00d9e8"
  }
];

export default function Welcome({ onEnter, onLogin }) {
  const [match, setMatch] = useState(null);
  const [scoreLoading, setScoreLoading] = useState(true);
  const [scoreError, setScoreError] = useState(false);

  useEffect(() => {
    let active = true;

    const loadScore = async () => {
      try {
        const response = await fetch(`${API_URL}/api/matches`);

        if (!response.ok) {
          throw new Error("Unable to load matches");
        }

        const data = await response.json();

        const matches = Array.isArray(data) ? data : [];

        const liveMatch = matches.find((item) => {
          const team1 = item.team1?.toLowerCase();
          const team2 = item.team2?.toLowerCase();

          return (
            item.id === "demo" ||
            (team1 === "india" && team2 === "australia")
          );
        });

        if (active) {
          if (liveMatch) {
            setMatch(liveMatch);
            setScoreError(false);
          } else {
            setMatch(null);
            setScoreError(true);
          }

          setScoreLoading(false);
        }
      } catch (error) {
        console.error("Welcome score error:", error);

        if (active) {
          setScoreError(true);
          setScoreLoading(false);
        }
      }
    };

    loadScore();

    const interval = setInterval(loadScore, 3000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const displayOvers = match?.overs ?? "0.0";
  const displayScore = match?.score ?? "0/0";
  const displayRunRate = match?.runRate ?? "0.00";

  return (
    <div className="kb-welcome">

      {/* NAVBAR */}
      <header className="kb-navbar">
        <div className="kb-brand">
          <span className="kb-brand-icon">🏏</span>
          KRIK<span>BUZZ</span>
          <small>LIVE</small>
        </div>

        <nav className="kb-nav-links">
          <a href="#kb-home">HOME</a>
          <a href="#kb-features">FEATURES</a>
          <a href="#kb-players">PLAYERS</a>
          <a href="#kb-match">MATCHES</a>
          <a href="#kb-features">FAN ZONE</a>
        </nav>

        <button className="kb-login" onClick={onLogin}>
          <UserRound size={17} />
          LOGIN
        </button>
      </header>

      {/* HERO */}
      <section className="kb-hero" id="kb-home">

        <div className="kb-hero-bg"></div>

        <div className="kb-hero-content">

          <div className="kb-eyebrow">
            <span className="kb-live-dot"></span>
            THE ULTIMATE LIVE CRICKET EXPERIENCE
          </div>

          <h1>
            EVERY BALL.
            <br />
            EVERY <span>MOMENT.</span>
            <br />
            EVERY EMOTION.
          </h1>

          <p className="kb-hero-description">
            Experience cricket like never before.
            Live scores, ball-by-ball commentary,
            match insights, player stats and fan conversations.
          </p>

          <div className="kb-actions">
            <button className="kb-primary-btn" onClick={onEnter}>
              EXPLORE LIVE MATCH
              <ArrowRight size={19} />
            </button>

            <button className="kb-secondary-btn" onClick={onLogin}>
              <Play size={18} />
              SIGN IN
            </button>
          </div>

          <div className="kb-player-collage">
            <img src="/players/virat-kohli.jpg" alt="Virat Kohli" />
            <img src="/players/rohit-sharma.jpg" alt="Rohit Sharma" />
            <img src="/players/hardik-pandya.jpg" alt="Hardik Pandya" />
          </div>

          <div className="kb-mini-features">
            <div>
              <Radio />
              <span>
                <b>LIVE SCORES</b>
                <small>Real-time Updates</small>
              </span>
            </div>

            <div>
              <MessageCircle />
              <span>
                <b>FAN ZONE</b>
                <small>Live Chat & Reactions</small>
              </span>
            </div>

            <div>
              <BarChart3 />
              <span>
                <b>MATCH STATS</b>
                <small>In-depth Insights</small>
              </span>
            </div>

            <div>
              <Zap />
              <span>
                <b>FAST & RELIABLE</b>
                <small>Instant Updates</small>
              </span>
            </div>
          </div>
        </div>

        {/* LIVE MATCH CARD */}
        <div className="kb-match-card" id="kb-match">

          <div className="kb-card-heading">
            <span>
              <Radio size={17} />
              LIVE MATCH
            </span>

            <span>
              INTERNATIONAL CRICKET
              <Trophy size={16} />
            </span>
          </div>

          {/* TEAMS AND FLAGS */}
          <div className="kb-team-row">

            <div className="kb-team">
              <div className="kb-flag">
                <img
                  src="https://flagcdn.com/w160/in.png"
                  alt="India Flag"
                />
              </div>
              <h3>{match?.team1 || "INDIA"}</h3>
            </div>

            <div className="kb-vs">
              <strong>VS</strong>
              <span className="kb-live-status">
                {match?.status || "LIVE"}
              </span>
            </div>

            <div className="kb-team">
              <div className="kb-flag">
                <img
                  src="https://flagcdn.com/w160/au.png"
                  alt="Australia Flag"
                />
              </div>
              <h3>{match?.team2 || "AUSTRALIA"}</h3>
            </div>

          </div>

          <div className="kb-card-divider"></div>

          {/* LIVE SCORE */}
          <div className="kb-score-heading">
            LIVE SCOREBOARD
          </div>

          {scoreLoading && !match ? (
            <div className="kb-score-message">
              Connecting to live scoreboard...
            </div>
          ) : scoreError && !match ? (
            <div className="kb-score-message">
              Score unavailable. Retrying...
            </div>
          ) : (
            <>
              <div className="kb-score-display">

                <div>
                  <strong>{displayScore}</strong>
                  <span>{match?.team1 || "INDIA"}</span>
                  <span>Overs: {displayOvers}</span>
                </div>

                <b className="kb-score-vs">VS</b>

                <div>
                  <strong>{match?.wickets ?? 0} W</strong>
                  <span>{match?.team2 || "AUSTRALIA"}</span>
                  <span>Run Rate: {displayRunRate}</span>
                </div>

              </div>

              <p className="kb-match-caption">
                {match?.venue || "International Cricket"}
              </p>

              <div className="kb-match-info">
                <span>
                  Target: {match?.target ?? "—"}
                </span>

                <span>
                  Runs: {match?.runs ?? 0}
                </span>

                <span>
                  Status: {match?.status || "LIVE"}
                </span>
              </div>
            </>
          )}

          <div className="kb-card-divider"></div>

          <button className="kb-view-match" onClick={onEnter}>
            VIEW LIVE MATCH CENTRE
            <ArrowRight size={19} />
          </button>

        </div>
      </section>

      {/* FEATURES */}
      <section className="kb-features-section" id="kb-features">

        <div className="kb-section-heading">
          <span>WHY KRIKBUZZ LIVE?</span>
          <h2>Everything You Need in One Place</h2>
        </div>

        <div className="kb-feature-grid">
          {features.map((feature) => {
            const Icon = feature.icon;

            return (
              <div className="kb-feature-card" key={feature.title}>
                <Icon
                  style={{ color: feature.color }}
                  size={39}
                />

                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* PLAYERS */}
      <section className="kb-players-section" id="kb-players">

        <div className="kb-section-heading">
          <span>THE GAME CHANGERS</span>
          <h2>Meet The Cricket Superstars</h2>
          <p>
            Celebrate the players who make every match special.
          </p>
        </div>

        <div className="kb-player-grid">
          {players.map((player) => (
            <div className="kb-player-card" key={player.name}>
              <img
                src={player.image}
                alt={player.name}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />

              <h3>{player.name}</h3>
              <span>INDIA 🇮🇳</span>
            </div>
          ))}
        </div>
      </section>

      {/* BOTTOM CTA */}
      <section className="kb-bottom-cta">
        <Trophy size={42} />

        <h2>READY FOR THE NEXT BALL?</h2>

        <p>Your cricket experience starts here.</p>

        <button onClick={onEnter}>
          ENTER KRIKBUZZ
          <ArrowRight size={18} />
        </button>
      </section>

      {/* FOOTER */}
      <footer className="kb-footer">
        <div className="kb-brand">
          🏏 KRIK<span>BUZZ</span>
        </div>

        <p>
          BUILT FOR CRICKET FANS. MADE FOR EVERY MOMENT.
        </p>
      </footer>

    </div>
  );
}