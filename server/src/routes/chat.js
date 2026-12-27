import { Router } from 'express';
import db from '../db.js';
import { authRequired } from '../auth.js';
import { bus } from '../simulator.js';
import { moderate } from '../llm.js';

const router = Router();

// Rate limit: 5 messages per 10 seconds per user (in-memory sliding window).
const WINDOW_MS = 10_000;
const MAX_MSGS = 5;
const hits = new Map(); // userId -> number[]

function rateLimited(userId) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_MSGS) {
    hits.set(userId, list);
    return true;
  }
  list.push(now);
  hits.set(userId, list);
  return false;
}

router.get('/:id/chat', (req, res) => {
  const since = Number(req.query.since || 0);
  const messages = db.prepare(`
    SELECT c.id, c.match_id, c.user_id, c.text, c.created_at, u.name AS user_name
    FROM chat_messages c JOIN users u ON u.id = c.user_id
    WHERE c.match_id = ? AND c.id > ?
    ORDER BY c.id LIMIT 200
  `).all(req.params.id, since);
  res.json({ messages });
});

router.post('/:id/chat', authRequired, async (req, res) => {
  const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
  if (!match) return res.status(404).json({ error: 'match not found' });

  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'text is required' });
  if (text.length > 500) return res.status(400).json({ error: 'message too long (max 500 chars)' });

  if (rateLimited(req.user.id)) {
    return res.status(429).json({ error: 'slow down — max 5 messages per 10 seconds' });
  }

  const verdict = await moderate(text);
  if (verdict.blocked) {
    return res.status(422).json({ error: 'message blocked by moderation', reason: verdict.reason });
  }

  const info = db.prepare(
    'INSERT INTO chat_messages (match_id, user_id, text) VALUES (?, ?, ?)'
  ).run(req.params.id, req.user.id, text);

  const message = db.prepare(`
    SELECT c.id, c.match_id, c.user_id, c.text, c.created_at, u.name AS user_name
    FROM chat_messages c JOIN users u ON u.id = c.user_id WHERE c.id = ?
  `).get(info.lastInsertRowid);

  bus.emit('chat', { matchId: req.params.id, message });
  res.status(201).json({ message });
});

export default router;
