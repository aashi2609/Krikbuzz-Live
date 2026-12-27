import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRouter, { authRequired, requireRole } from './auth.js';
import db from './db.js';

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);

// Placeholder until Phase 1 (simulator + match endpoints).
app.get('/api/matches', (req, res) => {
  res.json({ matches: db.prepare('SELECT * FROM matches').all() });
});

// Admin-only placeholder for the ball simulator (Phase 1).
app.post('/api/matches/:id/simulate', authRequired, requireRole('admin'), (req, res) => {
  res.status(501).json({ error: 'simulator not implemented yet' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal server error' });
});

app.listen(PORT, () => {
  console.log(`Krikbuzz API listening on http://localhost:${PORT}`);
});
