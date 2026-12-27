import db from './db.js';
import { bus } from './simulator.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

const bucketIndex = (b) => BUCKETS.indexOf(b);

// Points for a predicted bucket given the actual bucket: 10 exact, 3 adjacent.
export function pointsFor(predicted, actual) {
  const p = bucketIndex(predicted);
  const a = bucketIndex(actual);
  if (p === a) return 10;
  if (Math.abs(p - a) === 1) return 3;
  return 0;
}

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function getMatch(matchId) {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
}

// Runs scored during a specific (innings, over): all balls in that over,
// legal or not (wides/no-balls count toward the over's run total).
function overRuns(matchId, innings, over) {
  const row = db.prepare(
    `SELECT COALESCE(SUM(runs + extras), 0) AS total
     FROM balls WHERE match_id = ? AND innings = ? AND over = ?`
  ).get(matchId, innings, over);
  return row.total;
}

// Legal balls bowled in a specific over.
function overLegalBalls(matchId, innings, over) {
  return db.prepare(
    `SELECT COUNT(*) AS n FROM balls WHERE match_id = ? AND innings = ? AND over = ? AND legal = 1`
  ).get(matchId, innings, over).n;
}

// Has the target over started yet? (first legal ball of it has been bowled)
function overStarted(match, innings, over) {
  if (innings < match.current_innings) return true; // already played
  if (innings > match.current_innings) return false;
  return match.legal_balls > over * 6;
}

// Score every completed-but-unscored prediction for a match.
// An over counts as complete when it has 6 legal balls, or its innings has ended.
export function scoreCompletedOvers(matchId) {
  const match = getMatch(matchId);
  if (!match) return 0;

  const pending = db.prepare(
    'SELECT * FROM predictions WHERE match_id = ? AND scored = 0'
  ).all(matchId);
  if (!pending.length) return 0;

  let scored = 0;
  const update = db.prepare('UPDATE predictions SET points = ?, scored = 1 WHERE id = ?');

  for (const p of pending) {
    const inningsDone = p.innings < match.current_innings;
    const overDone = overLegalBalls(matchId, p.innings, p.over) >= 6;
    if (!inningsDone && !overDone) continue;

    const runs = overRuns(matchId, p.innings, p.over);
    const actual = bucketForRuns(runs);
    update.run(pointsFor(p.bucket, actual), p.id);
    scored++;
  }
  if (scored > 0) bus.emit('leaderboard', { matchId });
  return scored;
}

// Validate and record a prediction. Returns { ok, error?, status?, prediction? }.
export function createPrediction({ matchId, userId, innings, over, bucket }) {
  const match = getMatch(matchId);
  if (!match) return { ok: false, status: 404, error: 'match not found' };
  if (match.status === 'finished') return { ok: false, status: 409, error: 'match is finished' };

  if (![1, 2].includes(innings)) return { ok: false, status: 400, error: 'innings must be 1 or 2' };
  if (!Number.isInteger(over) || over < 0 || over >= match.overs_per_innings) {
    return { ok: false, status: 400, error: `over must be 0-${match.overs_per_innings - 1}` };
  }
  if (!BUCKETS.includes(bucket)) {
    return { ok: false, status: 400, error: `bucket must be one of ${BUCKETS.join(', ')}` };
  }
  if (innings > match.current_innings) {
    // Predicting a future innings is allowed only for the immediately next one.
    if (innings > match.current_innings + 1) {
      return { ok: false, status: 409, error: 'that innings has not begun yet' };
    }
  }
  if (overStarted(match, innings, over)) {
    return { ok: false, status: 409, error: 'predictions are locked — that over has started' };
  }

  try {
    const info = db.prepare(
      'INSERT INTO predictions (match_id, user_id, innings, over, bucket) VALUES (?, ?, ?, ?, ?)'
    ).run(matchId, userId, innings, over, bucket);
    const prediction = db.prepare('SELECT * FROM predictions WHERE id = ?').get(info.lastInsertRowid);
    return { ok: true, prediction };
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return { ok: false, status: 409, error: 'you already predicted this over' };
    }
    throw err;
  }
}

export function leaderboard(matchId) {
  scoreCompletedOvers(matchId);
  return db.prepare(`
    SELECT u.id AS user_id, u.name, u.email,
           COALESCE(SUM(p.points), 0) AS points,
           COUNT(p.id) AS predictions
    FROM predictions p
    JOIN users u ON u.id = p.user_id
    WHERE p.match_id = ?
    GROUP BY u.id
    ORDER BY points DESC, u.name ASC
  `).all(matchId);
}

export function myPredictions(matchId, userId) {
  scoreCompletedOvers(matchId);
  return db.prepare(
    'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY innings, over'
  ).all(matchId, userId);
}
