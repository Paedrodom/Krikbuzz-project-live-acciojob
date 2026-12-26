# Krikbuzz Live
A live cricket match centre: React client, Node server, SQLite, Groq.

## Setup (Node 22.13+)
    cp .env.example .env      # Windows: copy .env.example .env
    npm install
    npm run build
    node --env-file=.env server/index.js

Open http://localhost:3000. Tests: `node --test`.

## Test logins
| Role | Email | Password |
|---|---|---|
| Admin | value of `ADMIN_EMAIL` | value of `ADMIN_PASSWORD` |
| Fan | create with "I am new here" | 6+ characters |

The admin is created at startup. No fan account is seeded.

## Feature status
"Built" means the code exists. Change it to "Verified" only after you have tested it.

| Item | Status | Notes |
|---|---|---|
| M1 Auth and roles | Built | JWT, scrypt, admin-only simulate |
| M2 Live feed | Built | Sequenced balls, fictional players |
| M3 Realtime and replay | Built | 50-client, 1 s target not load-tested |
| M4 Predictions, leaderboard | Built | |
| M5 Chat, limit, moderation | Built | Only the word list applies if the AI is down |
| M6 AI commentary and ask | Built | Ask covers a few question types, current innings |
| M7 UI and accessibility | Partial | Basic states and labels, no accessibility audit |
| G1 Redis scaling | Not done | |
| G2 Innings summary | Not done | |
| Bonus | Not done | |
| Tests | Partial | Two unit tests, no contract tests |

## AI usage log
| Date | Tool | Used for | My part |
|---|---|---|---|
| 27 Dec 2026 | Claude | Generated the initial server, client and tests | (fill in) |
| 27 Dec 2026 | Claude | Setup help, code walkthrough | (fill in) |
| 27 Dec 2026 | Claude | Drafted README, ARCHITECTURE and .env.example | (fill in) |

Inside the app, Groq writes commentary, moderates chat and classifies questions.