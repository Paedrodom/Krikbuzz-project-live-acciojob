import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { DatabaseSync } from 'node:sqlite';
import { nextBall, points, isInningsOver } from './cricket.js';
import { llm, isAbusive, answer } from './ai.js';

const { PORT = 3000, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, DB_FILE = 'krikbuzz.db' } = process.env;
if (!JWT_SECRET) throw new Error('Set JWT_SECRET');

const db = new DatabaseSync(DB_FILE);
db.exec(`
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, hash TEXT, role TEXT);
  CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT);
  CREATE TABLE IF NOT EXISTS predictions(user INTEGER, game INTEGER, innings INTEGER, over INTEGER, bucket TEXT,
    UNIQUE(user, game, innings, over));
  CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, user INTEGER, name TEXT, text TEXT);
`);
const toBall = row => ({ ...JSON.parse(row.data), seq: row.seq, type: 'ball' });
const ballsAfter = seq => db.prepare('SELECT * FROM balls WHERE seq > ? ORDER BY seq').all(seq).map(toBall);
const lastBall = () => {
  const row = db.prepare('SELECT * FROM balls ORDER BY seq DESC LIMIT 1').get();
  return row && toBall(row);
};

const scrypt = (password, salt) => new Promise((ok, fail) =>
  crypto.scrypt(password, salt, 64, (err, key) => (err ? fail(err) : ok(key))));
async function createUser(email, password, name, role) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = `${salt}:${(await scrypt(password, salt)).toString('hex')}`;
  const { lastInsertRowid } = db.prepare('INSERT INTO users(email,name,hash,role) VALUES(?,?,?,?)').run(email, name, hash, role);
  return { id: Number(lastInsertRowid), email, name, role };
}
const session = ({ id, email, name, role }) =>
  ({ token: jwt.sign({ id, name, role }, JWT_SECRET, { expiresIn: '7d' }), user: { id, email, name, role } });

// The admin is seeded from env vars, so nobody can sign up as one.
if (ADMIN_EMAIL && ADMIN_PASSWORD && !db.prepare('SELECT 1 FROM users WHERE email=?').get(ADMIN_EMAIL.toLowerCase()))
  await createUser(ADMIN_EMAIL.toLowerCase(), ADMIN_PASSWORD, 'Admin', 'admin');

const app = express();
app.use(express.json({ limit: '10kb' }));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(message) {
  const text = JSON.stringify(message);
  for (const client of wss.clients) if (client.readyState === 1) client.send(text);
}

// Replay is synchronous, so no live ball can slip in between old and new ones.
wss.on('connection', (socket, req) => {
  const query = new URL(req.url, 'http://x').searchParams;
  if (query.get('matchId') !== 'demo') return socket.close(1008, 'Unknown match');
  for (const ball of ballsAfter(Number(query.get('since')) || 0)) socket.send(JSON.stringify(ball));
  socket.on('error', () => {});
});

function bowl() {
  const ball = nextBall(lastBall());
  ball.commentary = `${ball.bowler} to ${ball.batter}: ${ball.wicket ? 'OUT' : ball.wide ? 'wide' : `${ball.runs} run(s)`}.`;
  const { lastInsertRowid } = db.prepare('INSERT INTO balls(data) VALUES(?)').run(JSON.stringify(ball));
  const saved = { ...ball, seq: Number(lastInsertRowid), type: 'ball' };
  broadcast(saved);
  addCommentary(saved); // deliberately not awaited
  return saved;
}

async function addCommentary({ seq, batter, bowler, runs, wide, wicket }) {
  const text = await llm('Write one lively cricket commentary line, under 20 words, using only the facts given. Invent no scores, shot directions or history.',
    JSON.stringify({ batter, bowler, runs, wide, wicket }));
  if (!text) return;
  db.prepare("UPDATE balls SET data = json_set(data, '$.commentary', ?) WHERE seq = ?").run(text, seq);
  broadcast({ type: 'commentary', seq, text });
}

const auth = (req, res, next) => {
  try {
    req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Log in first' });
  }
};
const demoOnly = (req, res, next) => (req.params.id === 'demo' ? next() : res.status(404).json({ error: 'Match not found' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body || {};
  if (![email, password, name].every(v => typeof v === 'string' && v.trim()) || !email.includes('@') || password.length < 6)
    return res.status(400).json({ error: 'Give a name, a valid email and 6+ character password' });
  try {
    res.status(201).json(session(await createUser(email.trim().toLowerCase(), password, name.trim().slice(0, 30), 'fan')));
  } catch {
    res.status(409).json({ error: 'That email is already registered' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  const [salt, hash] = user?.hash.split(':') ?? [];
  const ok = user && crypto.timingSafeEqual(await scrypt(String(password), salt), Buffer.from(hash, 'hex'));
  ok ? res.json(session(user)) : res.status(401).json({ error: 'Wrong email or password' });
});

app.get('/api/matches', (req, res) =>
  res.json({ matches: [{ id: 'demo', title: 'Ambala Aces v Delhi Strikers', status: 'live', score: lastBall() ?? null }] }));

app.use('/api/matches/:id', demoOnly);
app.get('/api/matches/:id/balls', (req, res) => res.json({ balls: ballsAfter(Number(req.query.since) || 0) }));

app.post('/api/matches/:id/predictions', auth, (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!['0-5', '6-10', '11+'].includes(bucket)) return res.status(400).json({ error: 'Bad bucket' });
  const last = lastBall();
  // Only the first over that has not started is open.
  const ended = last && isInningsOver(last);
  const open = !last ? { game: 1, innings: 1, over: 1 }
    : ended ? { game: last.game + (last.innings === 2 ? 1 : 0), innings: 3 - last.innings, over: 1 }
    : { game: last.game, innings: last.innings, over: last.over + 1 };
  if (innings !== open.innings || over !== open.over || over > 20)
    return res.status(409).json({ error: 'That over is locked or not open yet', open });
  try {
    db.prepare('INSERT INTO predictions VALUES(?,?,?,?,?)').run(req.user.id, open.game, innings, over, bucket);
    res.status(201).json({ ok: true });
  } catch {
    res.status(409).json({ error: 'You already predicted this over' });
  }
});

app.get('/api/matches/:id/leaderboard', (req, res) => {
  const overs = new Map();
  for (const b of ballsAfter(0)) {
    const key = `${b.game}-${b.innings}-${b.over}`;
    const o = overs.get(key) ?? { runs: 0, done: false };
    o.runs += b.runs;
    o.done = (!b.wide && b.legal % 6 === 0) || Boolean(isInningsOver(b));
    overs.set(key, o);
  }
  const table = {};
  for (const p of db.prepare('SELECT p.*, u.name FROM predictions p JOIN users u ON u.id = p.user').all()) {
    const o = overs.get(`${p.game}-${p.innings}-${p.over}`);
    table[p.user] ??= { name: p.name, points: 0 };
    if (o?.done) table[p.user].points += points(p.bucket, o.runs);
  }
  res.json({ leaderboard: Object.values(table).sort((a, b) => b.points - a.points).slice(0, 20) });
});

const recent = new Map(); // user id -> times of recent messages
app.get('/api/matches/:id/chat', (req, res) =>
  res.json({ messages: db.prepare('SELECT * FROM chat ORDER BY id DESC LIMIT 50').all().reverse() }));
app.post('/api/matches/:id/chat', auth, async (req, res) => {
  const text = String(req.body?.text ?? '').trim();
  if (!text || text.length > 200) return res.status(400).json({ error: 'Message must be 1-200 characters' });
  const times = (recent.get(req.user.id) ?? []).filter(t => Date.now() - t < 10_000);
  if (times.length >= 5) return res.status(429).json({ error: 'Slow down: 5 messages per 10 seconds' });
  recent.set(req.user.id, [...times, Date.now()]);
  if (await isAbusive(text)) return res.status(422).json({ error: 'Message blocked by moderation' });
  const { lastInsertRowid } = db.prepare('INSERT INTO chat(user,name,text) VALUES(?,?,?)').run(req.user.id, req.user.name, text);
  broadcast({ type: 'chat', id: Number(lastInsertRowid), name: req.user.name, text });
  res.status(201).json({ ok: true });
});

app.post('/api/matches/:id/ask', auth, async (req, res) => {
  const question = String(req.body?.question ?? '').slice(0, 200);
  res.json({ answer: await answer(question, ballsAfter(0)) });
});

app.post('/api/matches/:id/simulate', auth, (req, res) =>
  req.user.role === 'admin' ? res.json({ ball: bowl() }) : res.status(403).json({ error: 'Admins only' }));

app.use(express.static('client/dist'));
server.listen(PORT, () => console.log(`Listening on ${PORT}`));
setInterval(bowl, 2500);
