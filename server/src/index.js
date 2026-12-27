import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRouter from './auth.js';
import matchesRouter from './routes/matches.js';
import { seedDemoMatch, startSimulator } from './simulator.js';

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal server error' });
});

seedDemoMatch();
if (process.env.SIMULATE !== 'off') startSimulator();

app.listen(PORT, () => {
  console.log(`Krikbuzz API listening on http://localhost:${PORT}`);
});
