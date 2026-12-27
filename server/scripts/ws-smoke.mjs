// Smoke test: verifies WS replay (since) + live fan-out.
// Usage: node scripts/ws-smoke.mjs [matchId] [since]
// Run with the server up (SIMULATE=off recommended so balls only come from /simulate).
import WebSocket from 'ws';

const matchId = process.argv[2] || 'demo';
const since = process.argv[3] || '0';
const url = `ws://localhost:4000/ws?matchId=${matchId}&since=${since}`;

const ws = new WebSocket(url);
const seen = [];

ws.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.type === 'ball') {
    seen.push(msg.seq);
    console.log(`ball seq=${msg.seq} inn=${msg.innings} ${msg.over}.${msg.ball} runs=${msg.runs}+${msg.extras} wk=${msg.wicket}`);
  } else {
    console.log(`msg type=${msg.type}`);
  }
});

ws.on('open', () => {
  console.log(`connected: ${url}`);
  // After replay settles, ask server (via separate process) to bowl — here we just listen 12s.
  setTimeout(() => {
    console.log(`done. ball seqs received: ${seen.join(',')}`);
    ws.close();
    process.exit(0);
  }, 12000);
});

ws.on('error', (e) => { console.error('ws error:', e.message); process.exit(1); });
