# Architecture

## Components

```text
React client ── HTTP ──> Express API ──> SQLite
     │                       │
     └── WebSocket <── match hub <── simulator
                             │
                   asynchronous AI provider
```

The client displays the current match, scorecard, commentary, predictions, leaderboard, chat and match assistant. The server stores deliveries before broadcasting them. The simulator runs every 2.5 seconds and advances to a new innings or match when the previous one ends.

## Data model

- Users hold account details and a role.
- Balls contain match ID, sequence, innings, over, ball, batter, bowler, runs, wicket, legality, extras and commentary.
- Predictions identify a user, match, innings and over, with a bucket and awarded points.
- Chats record the match, user, message and time.

Legal deliveries determine overs. The run rate uses runs divided by legal balls, multiplied by six. Innings numbers continue increasing across demo cycles so predictions remain distinct. Sequence numbers continue across normal cycles.

## Replay

The client reconnects with its last received sequence. The server sends stored balls in ascending sequence order before processing subsequent live events. The client merges by sequence to avoid duplicates. The HTTP ball endpoint also returns all records after the requested sequence. The simulator and hub share one Node.js process.

## AI and grounding

The server broadcasts each delivery immediately with a local description. A configured provider can replace that description asynchronously and the hub sends a commentary update. The assistant calculates facts from stored deliveries and asks the model to select fact IDs. Only the server's fact text is returned. Unsupported questions receive a refusal. Chat moderation uses provider classification when configured.

At the end of an innings, the server stores three factual highlights. A configured provider can select three from the available recorded facts. Local highlights remain available if inference fails.

## Trade-offs and scale

SQLite and an in-process hub keep the demo simple. At 100,000 fans, connection memory, outbound bandwidth and synchronous database work become pressure points. Multiple instances require a shared event bus and shared persistence, plus coordination so one simulator produces each ball. Redis pub/sub and a database such as Postgres are possible next steps. Replay must remain available from durable storage even if a pub/sub message is missed.

AI requests add latency and provider cost. Commentary never waits for inference, but provider limits can leave the local description in place. The service worker caches the application shell and public score responses for offline viewing after an online visit.
