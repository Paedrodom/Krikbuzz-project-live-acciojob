import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

async function api(path, body) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function useLiveMatch() {
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [online, setOnline] = useState(false);

  useEffect(() => {
    let socket, timer, lastSeq = 0, stopped = false;
    const addChat = list => setChat(old =>
      [...new Map([...old, ...list].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id).slice(-50));
    function connect() {
      // const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      // socket = new WebSocket(`${scheme}://${location.host}/ws?matchId=demo&since=${lastSeq}`);
      const wsBase = import.meta.env.VITE_WS_URL ||
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
      socket = new WebSocket(`${wsBase}/ws?matchId=demo&since=${lastSeq}`);
      socket.onopen = () => {
        setOnline(true);
        api('/matches/demo/chat').then(d => addChat(d.messages)).catch(() => {});
      };
      socket.onmessage = e => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'ball' && msg.seq > lastSeq) {
          lastSeq = msg.seq;
          setBalls(old => [...old.slice(-59), msg]);
        }
        if (msg.type === 'commentary') setBalls(old => old.map(b => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b)));
        if (msg.type === 'chat') addChat([msg]);
      };
      socket.onclose = () => {
        setOnline(false);
        if (!stopped) timer = setTimeout(connect, 1500);
      };
    }
    connect();
    return () => { stopped = true; clearTimeout(timer); socket.close(); };
  }, []);

  return { balls, chat, online };
}

function TextForm({ label, button, onSend }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setError('');
    try { await onSend(text); setText(''); } catch (err) { setError(err.message); }
  }
  return (
    <form onSubmit={submit}>
      <input aria-label={label} placeholder={label} value={text} onChange={e => setText(e.target.value)} required />
      <button>{button}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function Login({ onLogin }) {
  const [isNew, setNew] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    try {
      const data = await api(`/auth/${isNew ? 'signup' : 'login'}`, Object.fromEntries(new FormData(e.target)));
      localStorage.setItem('token', data.token);
      onLogin();
    } catch (err) { setError(err.message); }
  }
  return (
    <form onSubmit={submit} className="login">
      <h2>{isNew ? 'Create account' : 'Log in to play and chat'}</h2>
      {isNew && <input name="name" aria-label="Name" placeholder="Name" required />}
      <input name="email" type="email" aria-label="Email" placeholder="Email" required />
      <input name="password" type="password" aria-label="Password" placeholder="Password" minLength="6" required />
      <button>{isNew ? 'Sign up' : 'Log in'}</button>
      <button type="button" className="link" onClick={() => setNew(!isNew)}>{isNew ? 'I have an account' : 'I am new here'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function App() {
  const { balls, chat, online } = useLiveMatch();
  const [loggedIn, setLoggedIn] = useState(!!localStorage.getItem('token'));
  const [board, setBoard] = useState([]);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const last = balls.at(-1);
  const nextOver = last ? last.over + 1 : 1;

  useEffect(() => {
    api('/matches/demo/leaderboard').then(d => setBoard(d.leaderboard)).catch(() => {});
  }, [last?.over, last?.innings]);

  async function predict(bucket) {
    // At the end of an innings the open over is over 1 of the next one.
    const ended = last && (last.wickets >= 10 || last.legal >= 120 || (last.target && last.total >= last.target));
    const innings = ended ? 3 - last.innings : last?.innings ?? 1;
    const over = ended ? 1 : nextOver;
    try {
      await api('/matches/demo/predictions', { innings, over, bucket });
      setNote(`Locked in ${bucket} for over ${over}.`);
    } catch (err) { setNote(err.message); }
  }

  return (
    <main>
      <header>
        <h1>Ambala Aces v Delhi Strikers</h1>
        <p role="status">{online ? 'Live' : 'Reconnecting, missed balls will appear'}</p>
        {!last ? <p>Waiting for the first ball…</p> : (
          <div aria-live="polite">
            <strong>{last.total}/{last.wickets}</strong>
            <p>{Math.floor(last.legal / 6)}.{last.legal % 6} overs, run rate {(last.total * 6 / (last.legal || 1)).toFixed(2)}
              {last.target ? `, target ${last.target}` : ''}</p>
          </div>
        )}
      </header>

      <section>
        <h2>Ball by ball</h2>
        <ol className="feed">
          {[...balls].reverse().map(b => (
            <li key={b.seq}>
              <b className={b.wicket ? 'out' : b.runs >= 4 ? 'big' : ''}>{b.wicket ? 'W' : b.wide ? 'Wd' : b.runs}</b>
              <span>{b.commentary}</span>
            </li>
          ))}
        </ol>
      </section>

      {!loggedIn ? <Login onLogin={() => setLoggedIn(true)} /> : (
        <>
          <section>
            <h2>How many runs in the next over?</h2>
            {['0-5', '6-10', '11+'].map(b => <button key={b} onClick={() => predict(b)}>{b}</button>)}
            <p role="status">{note}</p>
          </section>
          <section>
            <h2>Ask the match</h2>
            <TextForm label="Who is the top scorer?" button="Ask"
              onSend={async question => setReply((await api('/matches/demo/ask', { question })).answer)} />
            <p aria-live="polite">{reply}</p>
          </section>
          <section>
            <h2>Fan chat</h2>
            <ul className="chat" aria-live="polite">
              {chat.length ? chat.map(m => <li key={m.id}><b>{m.name}</b> {m.text}</li>) : <li>No messages yet. Say something.</li>}
            </ul>
            <TextForm label="Message" button="Send" onSend={text => api('/matches/demo/chat', { text })} />
          </section>
          <button className="link" onClick={() => { localStorage.removeItem('token'); setLoggedIn(false); }}>Log out</button>
        </>
      )}

      <section>
        <h2>Leaderboard</h2>
        {board.length ? <ol>{board.map((p, i) => <li key={i}>{p.name}: {p.points}</li>)}</ol> : <p>No predictions yet.</p>}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
