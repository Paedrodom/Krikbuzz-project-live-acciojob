# Architecture

```mermaid
flowchart LR
  UI[React client] -- HTTP --> API[Express API]
  UI <-- WebSocket /ws --> HUB[WebSocket hub]
  SIM[Ball simulator, 2.5 s] --> DB[(SQLite)]
  SIM --> HUB
  API --> DB
  API --> HUB
  API --> LLM[Groq]
  SIM -. async commentary .-> LLM
```

API, hub and simulator run in one Node process.

## Data model
| Table | Columns | Notes |
|---|---|---|
| users | id, email (unique), name, hash, role | hash is salt:scrypt |
| balls | seq, data (JSON) | each ball carries game, innings, over, running totals, commentary |
| predictions | user, game, innings, over, bucket | unique on user, game, innings, over |
| chat | id, user, name, text | |

`game` increases each time the demo match loops, so old predictions never clash.

## Key flows
- **Replay:** the client reconnects with `since=<seq>`. Missed balls are sent synchronously before any live ball can be processed.
- **Locking:** only the first over that has not started accepts predictions.
- **Grounding:** for questions, the model picks a type and code computes the answer. Commentary is only prompted to stick to ball data, so it is not guaranteed.

## Trade-offs
| Choice | Gain | Cost |
|---|---|---|
| SQLite | No database server | One instance, needs a persistent disk |
| One process | Simple, ordered delivery | No horizontal scaling |
| Ball stored as JSON | Scoreboard is just the last ball | Harder to query in SQL |
| Scores computed on read | No stored totals to drift | Slows as balls accumulate |
| Rate limit in memory | Simple | Resets on restart |
| Token in localStorage | Simple | Exposed if the page has an XSS flaw |

## At 100,000 fans
The single process breaks first on socket count and fan-out. Leaderboard and ask also rescan every ball, and `since=0` replays the whole history. Fixes: several hubs with Redis pub/sub, one separate simulator, cached totals, capped replay with paging.
