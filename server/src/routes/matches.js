import { Router } from 'express';
import db from '../db.js';
import { simulateBall } from '../simulator.js';
import { authRequired, requireRole } from '../auth.js';
import { createPrediction, leaderboard, myPredictions } from '../predictions.js';

const router = Router();

function matchView(m) {
  if (!m) return null;
  const overs = Math.floor(m.legal_balls / 6);
  const balls = m.legal_balls % 6;
  return {
    ...m,
    overs: `${overs}.${balls}`,
    overs_bowled: m.legal_balls / 6,
    run_rate: m.legal_balls > 0 ? +(m.runs / (m.legal_balls / 6)).toFixed(2) : 0,
  };
}

router.get('/', (req, res) => {
  const matches = db.prepare('SELECT * FROM matches').all().map(matchView);
  res.json({ matches });
});

router.get('/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'match not found' });
  res.json({ match: matchView(m) });
});

router.get('/:id/balls', (req, res) => {
  const since = Number(req.query.since ?? 0);
  const balls = db.prepare(
    'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq LIMIT 500'
  ).all(req.params.id, since);
  res.json({ balls });
});

// Admin-only: bowl one ball immediately (manual tick for testing).
router.post('/:id/simulate', authRequired, requireRole('admin'), (req, res) => {
  try {
    const ball = simulateBall(req.params.id);
    res.status(201).json({ ball });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// Predictions (M4)
router.post('/:id/predictions', authRequired, (req, res) => {
  const { innings, over, bucket } = req.body || {};
  const result = createPrediction({
    matchId: req.params.id,
    userId: req.user.id,
    innings: Number(innings),
    over: Number(over),
    bucket,
  });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(201).json({ prediction: result.prediction });
});

router.get('/:id/predictions/mine', authRequired, (req, res) => {
  res.json({ predictions: myPredictions(req.params.id, req.user.id) });
});

router.get('/:id/leaderboard', (req, res) => {
  res.json({ leaderboard: leaderboard(req.params.id) });
});

export default router;
