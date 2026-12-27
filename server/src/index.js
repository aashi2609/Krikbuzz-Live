import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import authRouter from './auth.js';
import matchesRouter from './routes/matches.js';
import chatRouter from './routes/chat.js';
import { seedDemoMatch, startSimulator } from './simulator.js';
import { attachWebSocket } from './ws.js';

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', chatRouter);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal server error' });
});

const server = http.createServer(app);
attachWebSocket(server);

seedDemoMatch();
if (process.env.SIMULATE !== 'off') startSimulator();

server.listen(PORT, () => {
  console.log(`Krikbuzz API + WebSocket listening on http://localhost:${PORT}`);
});
