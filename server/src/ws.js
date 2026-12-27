import { WebSocketServer } from 'ws';
import db from './db.js';
import { bus } from './simulator.js';

// Every ball message: { type:'ball', seq, match_id, innings, over, ball, ... }
function ballMessage(ball) {
  return JSON.stringify({ type: 'ball', ...ball });
}

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return socket.destroy();
    }
    if (url.pathname !== '/ws') return socket.destroy();

    const matchId = url.searchParams.get('matchId') || 'demo';
    const since = Number(url.searchParams.get('since') || 0);

    wss.handleUpgrade(req, socket, head, (ws) => {
      // 1) Replay every ball the client missed, in order.
      const missed = db.prepare(
        'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq'
      ).all(matchId, since);
      for (const ball of missed) ws.send(ballMessage(ball));

      // 2) Send current scoreboard so late joiners see the state immediately.
      const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (match) ws.send(JSON.stringify({ type: 'match', match }));

      // 3) Stream live balls for this match.
      const onBall = (ball) => {
        if (ball.match_id === matchId && ws.readyState === ws.OPEN) {
          ws.send(ballMessage(ball));
        }
      };
      const onLeaderboard = ({ matchId: mid }) => {
        if (mid === matchId && ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'leaderboard', matchId: mid }));
        }
      };
      const onChat = ({ matchId: mid, message }) => {
        if (mid === matchId && ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'chat', message }));
        }
      };
      bus.on('ball', onBall);
      bus.on('leaderboard', onLeaderboard);
      bus.on('chat', onChat);
      const cleanup = () => {
        bus.off('ball', onBall);
        bus.off('leaderboard', onLeaderboard);
        bus.off('chat', onChat);
      };
      ws.on('close', cleanup);
      ws.on('error', cleanup);
    });
  });

  return wss;
}
