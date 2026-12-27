# Krikbuzz Live

#Live Link-https://krikbuzz-live-yymj.vercel.app/

A mobile-friendly cricket match centre with a continuously simulated demo match, live scores, commentary, predictions, fan chat and a match assistant.

## Run locally

Use Node.js 24 and npm.

1. In `server`, install dependencies with `npm ci` and copy `.env.example` to `.env`. Configure the environment values for your installation.
2. Start the server with `npm start` from `server`.
3. In another terminal, run `npm ci` and `npm run dev` from `client`. Open the address printed by Vite.
4. The client defaults to `http://localhost:5000`. Set `VITE_API_URL` in the client environment to use a different server.

The demo starts automatically and produces a delivery every 2.5 seconds. SQLite persists balls, users, predictions and chat in the server directory by default. Set `DB_FILE` to choose another location.

## AI features

Set `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` in the server environment to use an OpenAI-compatible chat provider. The example uses Groq. Commentary is generated asynchronously from each delivery. The assistant selects from facts calculated on the server. Chat moderation sends the message text to the configured provider. If inference fails, commentary retains its local description, the assistant uses supported local questions, and configured AI moderation temporarily rejects the message.

Without a provider, commentary, supported questions and basic chat moderation use local logic. This mode does not satisfy the live LLM requirement. Provider availability and quotas affect AI features.

## Tests

Run `npm test` in `server` and `npm run build` in `client`. The server tests start a temporary instance, exercise health and match endpoints, check 50 local WebSocket viewers and replay, and test grounded fact selection with a simulated provider. They do not measure internet latency or verify a live provider.

## Feature status

| Feature | Status |
| --- | --- |
| Demo simulator, stored balls, scoreboard and replay | Implemented |
| Accounts, roles, predictions and leaderboard | Existing project implementation retained |
| Match chat and moderation | Implemented, AI requires provider |
| Commentary and Ask the Match | Implemented, AI requires provider |
| Innings highlights | Three stored highlights, selected by AI when configured |
| Offline score view and voice input | Added, browser support varies |
| Redis across instances and push notifications | Not implemented |
| Live deployment | Not verified |

## Test accounts

Create a fan account through the sign-up screen. No shared test login is included in this copy.

## AI usage log

Codex assisted with the live connection, simulator, AI integration, offline shell, voice input, tests and documentation. Live provider output has not been verified with a real key.

## Deployment notes

Build the client with `npm run build` and host the resulting `client/dist` directory. Set `VITE_API_URL` to the deployed API address at build time. Run the server with persistent storage for its SQLite file and a configured AI provider. An ephemeral filesystem will lose data on redeploy. Check the deployed site in a private browser window before submitting its link.
