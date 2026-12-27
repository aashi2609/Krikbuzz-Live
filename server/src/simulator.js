import { EventEmitter } from 'node:events';
import db from './db.js';

// Event bus: Phase 2's WebSocket hub subscribes to 'ball' events.
export const bus = new EventEmitter();
bus.setMaxListeners(100);

const BALL_INTERVAL_MS = Number(process.env.BALL_INTERVAL_MS || 3000);
const DEMO_MATCH_ID = 'demo';

const TEAMS = {
  India: ['Rohit Sharma', 'Virat Kohli', 'Shubman Gill', 'Rishabh Pant', 'Hardik Pandya',
    'Ravindra Jadeja', 'Axar Patel', 'Jasprit Bumrah', 'Mohammed Siraj', 'Kuldeep Yadav',
    'Arshdeep Singh', 'Shardul Thakur', 'Ishan Kishan', 'Sanju Samson', 'Washington Sundar'],
  Australia: ['Travis Head', 'Steve Smith', 'Marnus Labuschagne', 'David Warner',
    'Glenn Maxwell', 'Marcus Stoinis', 'Alex Carey', 'Pat Cummins', 'Mitchell Starc',
    'Josh Hazlewood', 'Adam Zampa', 'Cameron Green', 'Tim David', 'Matt Short', 'Nathan Ellis'],
};

// Weighted ball outcomes: [runs, weight]. Wicket handled separately.
const RUN_OUTCOMES = [
  [0, 30], [1, 24], [2, 12], [3, 4], [4, 22], [6, 8],
];
const WICKET_PROB = 0.08;
const WIDE_PROB = 0.04;
const NOBALL_PROB = 0.03;

function pickWeighted(entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [value, w] of entries) {
    r -= w;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

export function seedDemoMatch() {
  const existing = db.prepare('SELECT id FROM matches WHERE id = ?').get(DEMO_MATCH_ID);
  if (existing) return;

  db.prepare(`INSERT INTO matches (id, name, team_a, team_b) VALUES (?, ?, ?, ?)`)
    .run(DEMO_MATCH_ID, 'India vs Australia — T20', 'India', 'Australia');

  const insertPlayer = db.prepare('INSERT INTO players (match_id, name, team, role) VALUES (?, ?, ?, ?)');
  for (const team of ['India', 'Australia']) {
    TEAMS[team].forEach((name, i) => {
      const role = i < 8 ? 'batsman' : 'bowler';
      insertPlayer.run(DEMO_MATCH_ID, name, team, role);
    });
  }

  // Pick opening players: team_a bats first.
  const teamA = db.prepare('SELECT team_a FROM matches WHERE id = ?').get(DEMO_MATCH_ID).team_a;
  const players = db.prepare(`SELECT * FROM players WHERE match_id = ? AND team = ? ORDER BY id`).all(DEMO_MATCH_ID, teamA);
  db.prepare(`UPDATE matches SET striker_id = ?, non_striker_id = ?, bowler_id = ? WHERE id = ?`)
    .run(players[0].id, players[1].id, null, DEMO_MATCH_ID);
}

function battingTeam(match) {
  // Innings 1: team_a bats, innings 2: team_b bats.
  return match.current_innings === 1 ? match.team_a : match.team_b;
}

function bowlingTeam(match) {
  return match.current_innings === 1 ? match.team_b : match.team_a;
}

function nextBatsman(match) {
  const team = battingTeam(match);
  const players = db.prepare(`SELECT * FROM players WHERE match_id = ? AND team = ? ORDER BY id`).all(match.id, team);
  // Dismissed batsmen are approximated by index = wickets faced count.
  const idx = Math.min(match.wickets, players.length - 1);
  return players[idx] || players[0];
}

function nextBowler(match, over) {
  const team = bowlingTeam(match);
  const players = db.prepare(`SELECT * FROM players WHERE match_id = ? AND team = ? ORDER BY id`).all(match.id, team);
  const bowlers = players.filter((p) => p.role !== 'batsman');
  const pool = bowlers.length ? bowlers : players;
  return pool[over % pool.length];
}

// Core: produce the next ball for a match. Returns the inserted ball row.
export function simulateBall(matchId = DEMO_MATCH_ID) {
  let match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) throw new Error(`match ${matchId} not found`);

  const maxLegal = match.overs_per_innings * 6;

  // Innings/loop transitions.
  if (match.status === 'finished' || match.current_innings > 2 || match.legal_balls >= maxLegal || match.wickets >= 10) {
    if (match.current_innings >= 2) {
      // Match complete — reset for a fresh loop, seq keeps increasing.
      db.prepare(`UPDATE matches SET status='live', current_innings=1, current_over=0, current_ball=0,
        legal_balls=0, runs=0, wickets=0 WHERE id=?`).run(match.id);
    } else {
      db.prepare(`UPDATE matches SET current_innings=current_innings+1, current_over=0, current_ball=0,
        legal_balls=0, runs=0, wickets=0 WHERE id=?`).run(match.id);
    }
    match = db.prepare('SELECT * FROM matches WHERE id = ?').get(match.id);
  }

  const r = Math.random();
  let runs = 0, extras = 0, wicket = 0, legal = 1;

  if (r < WIDE_PROB) {
    legal = 0; extras = 1;
  } else if (r < WIDE_PROB + NOBALL_PROB) {
    legal = 0; extras = 1;
  } else if (r < WIDE_PROB + NOBALL_PROB + WICKET_PROB) {
    wicket = 1;
  } else {
    runs = pickWeighted(RUN_OUTCOMES);
  }

  const legalBefore = match.legal_balls;
  const over = Math.floor(legalBefore / 6);
  const ballInOver = (legalBefore % 6) + 1;

  // Pick a bowler when none is set, and rotate at the first legal ball of each new over.
  let bowlerId = match.bowler_id ?? nextBowler(match, over).id;
  if (legal && legalBefore % 6 === 0 && legalBefore > 0) {
    bowlerId = nextBowler(match, over).id;
  }

  let strikerId = match.striker_id;
  let nonStrikerId = match.non_striker_id;
  let newWickets = match.wickets;

  if (wicket) {
    newWickets += 1;
    strikerId = nextBatsman({ ...match, wickets: newWickets }).id;
  } else if (legal && runs % 2 === 1) {
    [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
  }

  const newLegal = match.legal_balls + legal;
  const newRuns = match.runs + runs + extras;

  const info = db.prepare(`INSERT INTO balls
    (match_id, innings, over, ball, legal, batter_id, bowler_id, runs, extras, wicket)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(match.id, match.current_innings, over, ballInOver, legal, strikerId, bowlerId, runs, extras, wicket);

  db.prepare(`UPDATE matches SET
    current_over=?, current_ball=?, legal_balls=?, runs=?, wickets=?,
    striker_id=?, non_striker_id=?, bowler_id=?
    WHERE id=?`)
    .run(over, ballInOver, newLegal, newRuns, newWickets, strikerId, nonStrikerId, bowlerId, match.id);

  const ball = db.prepare('SELECT * FROM balls WHERE seq = ?').get(info.lastInsertRowid);
  bus.emit('ball', ball);
  return ball;
}

let timer = null;

export function startSimulator(matchId = DEMO_MATCH_ID) {
  if (timer) return;
  timer = setInterval(() => {
    try { simulateBall(matchId); }
    catch (err) { console.error('simulator error:', err); }
  }, BALL_INTERVAL_MS);
  timer.unref?.();
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}
