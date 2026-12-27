// LLM layer — provider-agnostic. Mock by default; set LLM_PROVIDER=gemini + GEMINI_API_KEY for real AI.
// All functions are designed to NEVER throw into the request path: callers get safe fallbacks.

const PROVIDER = process.env.LLM_PROVIDER || 'mock';

// ---------- Mock provider (deterministic, no network) ----------

const BLOCKED_TERMS = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy',
  'nigger', 'faggot', 'whore', 'slut', 'rape', 'porn',
];

const BLOCKED_PHRASES = [
  'go to hell', 'kill yourself', 'kys', 'stfu', 'shut up', 'sit down and shut up',
  'chutiya', 'madarchod', 'you suck', 'hate this team',
];

function mockModerate(text) {
  const lower = text.toLowerCase();
  const hit = BLOCKED_TERMS.find((t) => lower.includes(t));
  if (hit) return { blocked: true, reason: `prohibited language detected` };
  const phrase = BLOCKED_PHRASES.find((p) => lower.includes(p));
  if (phrase) return { blocked: true, reason: 'abusive or toxic message' };
  // Spam: same char repeated, or excessive caps+symbols
  if (/(.)\1{9,}/.test(text)) return { blocked: true, reason: 'repetitive spam' };
  if (text.length > 500) return { blocked: true, reason: 'message too long' };
  return { blocked: false };
}

function mockCommentary(ball, match) {
  if (ball.wicket) return `${bowlerName(ball)} strikes — wicket falls!`;
  if (ball.runs === 4) return `Crunched through the covers for four!`;
  if (ball.runs === 6) return `Launched into the stands — maximum!`;
  if (ball.legal === 0) return `Wide called — extra run.`;
  if (ball.runs === 0) return `Dot ball, pressure builds.`;
  return `${ball.runs} run${ball.runs > 1 ? 's' : ''} added.`;
}

function mockAsk(question, ctx) {
  const q = question.toLowerCase();
  if (q.includes('score') || q.includes('runs')) {
    return `The current score is ${ctx.runs}/${ctx.wickets} after ${ctx.overs} overs.`;
  }
  if (q.includes('top scorer') || q.includes('highest')) {
    return ctx.topScorer
      ? `${ctx.topScorer.name} is the top scorer with ${ctx.topScorer.runs} runs.`
      : 'No batter has scored yet this innings.';
  }
  if (q.includes('wicket') || q.includes('wickets')) {
    return `${ctx.wickets} wicket${ctx.wickets === 1 ? '' : 's'} have fallen this innings.`;
  }
  return `I can only answer questions about this match's score, overs, wickets and top scorer — I don't have data for that.`;
}

function bowlerName() { return 'The bowler'; }

// ---------- Public API ----------

export async function moderate(text) {
  if (PROVIDER === 'mock') return mockModerate(text);
  // TODO Phase 5: call Gemini/Groq/etc with moderation prompt; on any error return {blocked:false}
  return { blocked: false };
}

export async function commentary(ball, match) {
  if (PROVIDER === 'mock') return mockCommentary(ball, match);
  return null; // Phase 5
}

export async function ask(question, ctx) {
  if (PROVIDER === 'mock') return mockAsk(question, ctx);
  return `I can't answer that right now.`; // Phase 5
}
