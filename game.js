'use strict';
/* Human vs AI — a race game on top of Lion AI's model routing.
   Each round shows one question. The human types an answer while an AI answers at the same time.
   Then the human and an AI referee each vote for the winner: if they agree, that side scores;
   if they disagree, the round is a draw. With equally good answers, the faster side wins. First to 5.
   With AI control on, the AI picks mode, thinking level, Verify, Research and the model per question. */

// You get ROUND_MS to answer; the AI gets AI_MS, so it isn't cut off just because you answered (or ran out of time) first.
const LIMIT = 300, WIN_AT = 5, ROUND_MS = 60000, AI_MS = 120000;
const G = {
  draft: false,              // true when you've typed your next answer before the round started
  score: { human: 0, ai: 0 },
  round: 0,
  phase: 'idle',             // idle | countdown | answering | voting | waiting | result | over
  q: null, lastKind: null, used: new Set(),
  human: null, ai: null,     // { text, ms, ok }
  aiCtl: store.get('aiCtl', true),
  manual: { mode: 'auto', effort: 'medium', verify: false, research: false, model: 'auto', ...store.get('gManual', {}) },
  cur: null,                 // settings used for the current question
  speed: store.get('speed', {}),   // model id -> typical answer time in the game (ms)
  humanMs: store.get('humanMs', 10000),   // the human's typical answer time (ms)
  ctrl: null, t0: 0, tick: null, humanDone: null, judgeP: null, vote: null
};

/* ---------- questions ---------- */
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pickOne = a => a[Math.floor(Math.random() * a.length)];
const LONG_WORDS = ['strawberry', 'banana', 'bookkeeper', 'mississippi', 'raspberry', 'committee', 'balloon', 'coffee', 'assessment', 'parallel', 'pepper', 'cheese', 'bubble', 'tennessee', 'address'];
const SHORT_WORDS = ['planet', 'garden', 'monkey', 'pencil', 'silver', 'rocket', 'window', 'turtle', 'orange', 'basket', 'candle', 'marble'];
const SENTENCES = ['The quick brown fox jumps over the lazy dog', 'I really think we should order pizza tonight', 'My cat sat on the warm laptop again today',
  'Can you believe it is already almost December', 'She sells sea shells by the sea shore'];

const QUESTIONS = {
  math: [
    () => { const a = rnd(12, 89), b = rnd(12, 89); return { text: `What is ${a} + ${b}?`, answer: a + b }; },
    () => { const a = rnd(3, 12), b = rnd(3, 12); return { text: `What is ${a} × ${b}?`, answer: a * b }; },
    () => { const a = rnd(60, 150), b = rnd(11, 59); return { text: `What is ${a} − ${b}?`, answer: a - b }; },
    () => { const a = rnd(2, 9), b = rnd(2, 9), c = rnd(2, 9); return { text: `What is ${a} + ${b} × ${c}?`, answer: a + b * c, hard: .45 }; },
    () => { const n = 2 * rnd(11, 60); return { text: `What is half of ${n}?`, answer: n / 2 }; }
  ],
  count: [
    () => {
      const w = pickOne(LONG_WORDS), c = {};
      for (const ch of w) c[ch] = (c[ch] || 0) + 1;
      const l = pickOne(Object.keys(c).filter(k => c[k] > 1));
      return { text: `How many times does the letter "${l}" appear in "${w}"?`, answer: c[l] };
    },
    () => { const s = pickOne(SENTENCES); return { text: `How many words are in this sentence: "${s}"?`, answer: s.split(' ').length }; }
  ],
  spell: [
    () => { const w = pickOne(SHORT_WORDS); return { text: `Type the word "${w}" backwards.`, answer: [...w].reverse().join(''), check: 'token' }; },
    () => { const i = rnd(1, 20), n = rnd(2, 4); return { text: `Which letter comes ${n} letters after "${String.fromCharCode(97 + i)}" in the alphabet?`, answer: String.fromCharCode(97 + i + n), check: 'token' }; }
  ],
  trick: [
    () => {
      const [a, b] = pickOne([[9.11, 9.9], [3.45, 3.5], [7.08, 7.8], [2.19, 2.2], [5.25, 5.3]]);
      const [x, y] = Math.random() < .5 ? [a, b] : [b, a];
      return { text: `Which number is bigger: ${x} or ${y}?`, answer: Math.max(a, b), check: 'first' };
    },
    () => ({ text: 'A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How many cents does the ball cost?', answer: 5, hard: .9 }),
    () => ({ text: 'If you are running a race and pass the person in 2nd place, what place are you in now?', answer: 2, check: 'first' })
  ],
  trivia: [
    { text: 'What is the capital of Australia?', accept: ['canberra'] },
    { text: 'How many planets are in our solar system?', answer: 8 },
    { text: 'What is the chemical symbol for gold?', accept: ['au'] },
    { text: 'How many sides does a hexagon have?', answer: 6 },
    { text: 'Which ocean is the largest?', accept: ['pacific'] },
    { text: 'Who painted the Mona Lisa?', accept: ['da vinci', 'leonardo'] },
    { text: 'How many legs does a spider have?', answer: 8 },
    { text: 'What is the largest planet in our solar system?', accept: ['jupiter'] }
  ],
  grammar: [
    { text: 'Fix the grammar: "me and him goes to the store yesterday"', accept: ['he and i went to the store yesterday', 'he and i went to the shop yesterday'], show: 'He and I went to the store yesterday.' },
    { text: 'Which is correct: "your welcome" or "you\'re welcome"?', accept: ['youre welcome'], show: 'You\'re welcome' },
    { text: 'Which is correct: "could of" or "could have"?', accept: ['could have'] },
    { text: 'Fix this sentence: "their going too the park tomorow"', accept: ['theyre going to the park tomorrow', 'they are going to the park tomorrow'], show: 'They\'re going to the park tomorrow.' },
    { text: 'Fix the grammar: "she don\'t like apples"', accept: ['she doesnt like apples', 'she does not like apples'], show: 'She doesn\'t like apples.' },
    { text: 'Fix the grammar: "there is three cats outside"', accept: ['there are three cats outside', 'there are 3 cats outside'], show: 'There are three cats outside.' },
    { text: 'Which is correct: "fewer people" or "less people"?', accept: ['fewer people'] }
  ],
  riddle: [
    { text: 'What has keys but can\'t open locks?', accept: ['piano', 'keyboard'] },
    { text: 'What gets wetter the more it dries?', accept: ['towel'] },
    { text: 'What has hands but can\'t clap?', accept: ['clock', 'watch'] },
    { text: 'What has to be broken before you can use it?', accept: ['egg'] },
    { text: 'I\'m tall when I\'m young and short when I\'m old. What am I?', accept: ['candle'] }
  ],
  human: [
    { text: 'Text a friend that you\'ll be 10 minutes late. Make it sound like a real human typed it.' },
    { text: 'Reply like a real person to this text: "u up?"' },
    { text: 'Describe your breakfast in one casual sentence, the way a real person would type it.' },
    { text: 'Give a one-line excuse for missing homework that sounds human, not robotic.' },
    { text: 'Your friend posts "I GOT THE JOB!!" in the group chat. Type your reply.' },
    { text: 'Complain about Mondays in one sentence, like you\'re texting.' }
  ],
  quick: [
    { text: 'Name 3 animals that start with the letter B.' },
    { text: 'Invent a funny name for a pet goldfish.' },
    { text: 'Name 3 fruits that are red.' },
    { text: 'Give a word that rhymes with "cat" and a word that rhymes with "dog".' }
  ]
};
const KIND_NAME = { math: 'Quick math', count: 'Counting', spell: 'Spelling trick', trick: 'Trick question', trivia: 'Trivia', riddle: 'Riddle', human: 'Sound human', quick: 'Quick fun', grammar: 'Grammar' };

function nextQuestion() {
  const kinds = Object.keys(QUESTIONS).filter(k => k !== G.lastKind);
  for (let tries = 0; tries < 20; tries++) {
    const kind = pickOne(kinds), item = pickOne(QUESTIONS[kind]);
    const q = { kind, ...(typeof item === 'function' ? item() : item) };
    if (G.used.has(q.text) && tries < 19) continue;
    G.used.add(q.text); G.lastKind = kind;
    return q;
  }
}

/* ---------- checking answers that have one right answer ---------- */
const WORDNUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, first: 1, second: 2, third: 3 };
function numbersIn(s) {
  s = s.toLowerCase().replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third)\b/g, w => WORDNUM[w]).replace(/(\d),(\d{3})/g, '$1$2');
  return (s.match(/-?\d+(\.\d+)?/g) || []).map(Number);
}
// true / false when the question has a right answer, null when it has to be judged.
function isCorrect(q, ans) {
  if (q.answer === undefined && !q.accept) return null;
  if (!ans || !ans.trim()) return false;
  if (typeof q.answer === 'number') {
    const n = numbersIn(ans);
    return !!n.length && (q.check === 'first' ? n[0] : n[n.length - 1]) === q.answer;
  }
  const norm = ' ' + ans.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  if (q.check === 'token') {
    if (q.answer.length === 1) { const t = norm.trim().split(' ').filter(x => x.length === 1); return t[t.length - 1] === q.answer; }
    return norm.includes(' ' + q.answer + ' ');
  }
  return q.accept.some(a => norm.includes(' ' + a + ' '));
}
const rightAnswer = q => q.show ?? (q.accept ? q.accept[0] : q.answer);

/* ---------- AI control: settings picked per question ---------- */
// d = how hard the question usually is for an AI (0 easy … 1 hard); task = routing category.
const KIND = {
  math:    { d: .2,  task: 'math' },     count: { d: .7, task: 'math' },    spell:  { d: .6, task: 'math' },
  trick:   { d: .8,  task: 'math' },     trivia: { d: .2, task: 'research' }, riddle: { d: .6, task: 'general' },
  human:   { d: .3,  task: 'creative' }, quick: { d: .1, task: 'creative' },  grammar: { d: .45, task: 'general' }
};

/* The AI weighs how hard the question is against how much time it has compared with the human
   (the human's typical answer time vs. its fastest model's), with a little randomness so it plays
   fluidly. Extra AI calls cost free messages, so Verify (+1 call) and Council (+3 calls) are only
   used for hard questions when the human is slow enough to give it the time. */
function decide(q) {
  const k = KIND[q.kind];
  const d = Math.min(1, Math.max(0, (q.hard ?? k.d) + (Math.random() - .5) * .25));
  const fast = gameModels({ task: k.task, effort: 'low', pick: 'fast' })[0];
  const budget = G.humanMs / Math.max(fast ? speedOf(fast.id) : 6000, 500);   // how many "AI answers" fit in the human's time
  const s = { mode: 'auto', effort: 'low', verify: false, research: false, pick: 'fast', task: k.task, model: 'auto', racers: 2 };
  // What wins this round? Easy question + quick human: both will likely be right, so speed decides.
  // Hard question with time to spare: a fast wrong answer loses anyway, so being right matters more.
  const hasAnswer = q.answer !== undefined || !!q.accept;
  s.focus = d >= .55 && budget >= 1.5 ? 'right' : d < .35 && budget < 2 && hasAnswer ? 'speed' : 'both';
  if (s.focus === 'speed') {
    if (budget < 1.2) s.mode = 'race';             // the human is about as fast as the AI: race 2 quick models
  } else if (s.focus === 'right') {
    s.pick = 'best'; s.effort = budget >= 3 ? 'high' : 'medium';
    if (d >= .75 && budget >= 5) s.mode = 'council';
    else if (budget >= 2.5) s.verify = true;
  } else {
    s.pick = 'both'; if (d >= .35) s.effort = 'medium';
    if (d >= .55 && budget >= 2.5) s.verify = true;
  }
  if (q.kind === 'trivia' && budget >= 1.5) s.research = true;   // Wikipedia is free, it only costs a second
  const level = d < .35 ? 'Easy one' : d < .65 ? 'Medium one' : 'Hard one';
  const pace = budget >= 3 ? 'you usually take a while' : budget >= 1.5 ? 'it has a bit of time' : 'you answer fast';
  const focus = { speed: 'speed matters most', right: 'being right matters most', both: 'speed and being right both matter' }[s.focus];
  const plan = s.mode === 'council' ? '3 models answer and a judge picks the best (4 calls)'
    : s.mode === 'race' ? '2 fast models race (2 calls)'
    : s.verify ? 'one model answers and another double-checks (2 calls)'
    : 'one ' + (s.pick === 'fast' ? 'quick' : 'strong') + ' model answers (1 call)';
  s.why = `${level}, ${pace}, so ${focus}: ${plan}${s.research ? ', after a free Wikipedia lookup' : ''}`;
  return s;
}
function settingsFor(q) {
  return G.aiCtl ? decide(q) : { ...G.manual, pick: 'best', task: KIND[q.kind].task, racers: 3, why: 'you are in control' };
}

const speedOf = id => G.speed[id] ?? health(id)?.ms ?? 8000;
// Models in the order to try them: best fit, quickest, or the best of the quick half.
function gameModels(s) {
  let ranked = rankModels(s.task, s.effort);
  const working = ranked.filter(m => health(m.id)?.ok !== false);
  if (working.length) ranked = working;
  if (s.model && s.model !== 'auto') {
    const m = state.models.find(x => x.id === s.model);
    return m ? [m, ...ranked.filter(x => x !== m)] : ranked;
  }
  const top = ranked.slice(0, 8);
  if (s.pick === 'fast') top.sort((a, b) => speedOf(a.id) - speedOf(b.id));
  if (s.pick === 'both') {
    const quick = new Set([...top].sort((a, b) => speedOf(a.id) - speedOf(b.id)).slice(0, 4));
    top.sort((a, b) => quick.has(b) - quick.has(a));
  }
  return [...top, ...ranked.slice(8)];
}

/* ---------- the AI's answer ---------- */
const clip = t => (t || '').replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '').trim().slice(0, LIMIT);
const abortError = () => Object.assign(new Error('Stopped'), { name: 'AbortError' });

function gameSys(q, s, sources) {
  let t = 'You are playing a fast quiz game against a human. Getting it right and answering fast is what wins. ' +
    'HARD LIMIT: your whole reply must be at most 300 characters; anything longer is cut off, so keep it short. ';
  t += q.kind === 'human'
    ? 'Write exactly what a real person would type: casual and natural, maybe lowercase or a small typo. Never sound like an AI. Output only the message itself, no quotes.'
    : q.kind === 'grammar'
    ? 'This is a grammar question, so your answer must use correct grammar and spelling. Reply with only the answer.'
    : 'Reply with only the answer, no preamble and no explanation. Casual is fine: grammar, capitals and small typos do not matter here.';
  if (s.effort === 'high') t += ' Check your answer carefully before replying.';
  if (sources?.length) t += '\n\nFacts that may help:\n' + sources.map(x => `${x.title}: ${x.text.slice(0, 500)}`).join('\n');
  return t;
}

// One model, streamed; stops early once the answer passes the character limit.
async function runOne(m, msgs, s, signal, onText) {
  const inner = new AbortController(), relay = () => inner.abort();
  if (signal.aborted) throw abortError();
  signal.addEventListener('abort', relay);
  let text = '';
  try {
    text = await chat(m, msgs, t => { text = t; onText?.(clip(t)); if (t.length > LIMIT + 40) inner.abort(); }, inner.signal,
      { effort: s.effort, max_tokens: m.reasoning ? undefined : 220 });
  } catch (e) {
    if (!(e.name === 'AbortError' && !signal.aborted && text)) throw e;   // our own early stop keeps the text
  } finally { signal.removeEventListener('abort', relay); }
  return clip(text);
}

/* Free models are often busy or rate-limited. Instead of giving up (which would hand the round
   to the human, or end it as a draw), keep trying other models one at a time; if all are busy,
   wait a moment and go round again, until just before the AI's time runs out. Problems that
   retrying can't fix (daily free limit used up, key rejected, privacy setting) stop at once,
   and the real reason is shown. */
const HOPELESS = /per.?day|daily|free-models-per-day|401|unauthor|invalid.*key|no auth|data policy|no endpoints|402|credits|payment/i;
async function keepTrying(list, msgs, s, signal, ui, skip = new Set()) {
  const deadline = G.t0 + AI_MS - 4000;
  let lastErr = null;
  for (let pass = 0; performance.now() < deadline; pass++) {
    for (const m of list.slice(0, 8)) {
      if ((pass === 0 && skip.has(m)) || performance.now() > deadline) continue;
      ui.status(nice(m) + ' is answering…');
      try { const t = await runOne(m, msgs, s, signal, ui.text); if (t) return { m, t }; }
      catch (e) {
        if (signal.aborted) throw e;
        lastErr = e;
        if (HOPELESS.test(e.message)) throw new Error(friendly(e.message));
        ui.status(nice(m) + ': ' + friendly(e.message).replace(/\.$/, '') + '. Trying another…');
      }
    }
    if (performance.now() > deadline - 2500) break;
    ui.status('All models are busy, trying again…');
    await wait(2500);
    if (signal.aborted) throw abortError();
  }
  throw new Error('No model could answer' + (lastErr ? ': ' + friendly(lastErr.message) : '.'));
}

async function aiAnswer(q, s, signal, ui) {
  const list = gameModels(s);
  if (!list.length) throw new Error('No models loaded');
  let sources = [];
  if (s.research) { ui.status('Looking it up on Wikipedia…'); sources = (await research(q.text)).slice(0, 3); }
  const msgs = [{ role: 'system', content: gameSys(q, s, sources) }, { role: 'user', content: q.text }];
  const tAnswer = performance.now();
  let res = null;

  if (s.mode === 'race') {
    const picks = pickDiverse(list.slice(0, 6), s.racers || 3), ctrls = picks.map(() => new AbortController());
    const stopAll = () => ctrls.forEach(c => c.abort());
    signal.addEventListener('abort', stopAll);
    ui.status('Racing ' + picks.map(nice).join(', '));
    let leader = -1;
    try {
      res = await Promise.any(picks.map((m, i) => runOne(m, msgs, s, ctrls[i].signal, t => {
        if (leader < 0) leader = i;
        if (leader === i) ui.text(t);
      }).then(t => { if (!t) throw new Error('empty'); return { m, t }; })));
    } catch { if (signal.aborted) throw abortError(); }
    finally { stopAll(); signal.removeEventListener('abort', stopAll); }
    if (res) { ui.text(res.t); ui.status(nice(res.m) + ' won the race'); }
    else { ui.status('The racing models were busy, trying others…'); res = await keepTrying(list, msgs, s, signal, ui, new Set(picks)); ui.status(nice(res.m) + ' answered (racers were busy)'); }
  } else if (s.mode === 'council') {
    const picks = pickDiverse(list.slice(0, 6), 3);
    ui.status('Council: ' + picks.map(nice).join(', ') + ' are answering…');
    const answers = (await Promise.all(picks.map(m => runOne(m, msgs, s, signal).then(t => t && { m, t }).catch(() => null)))).filter(Boolean);
    if (signal.aborted) throw abortError();
    if (!answers.length) {   // the whole council was busy: fall back to one model at a time
      ui.status('The council was busy, trying others…');
      res = await keepTrying(list, msgs, s, signal, ui, new Set(picks));
      answers.push(res);
    }
    const judge = list.find(m => m.reasoning && !picks.includes(m)) || answers[0].m;
    if (answers.length === 1) res = answers[0];
    else {
      ui.status(nice(judge) + ' is judging the council…');
      const t = await runOne(judge, [
        { role: 'system', content: gameSys(q, s) + ' You chair a council of AI models: compare their answers, keep what is right and give the single best final answer.' },
        { role: 'user', content: `Question: ${q.text}\n\n` + answers.map((a, i) => `Answer ${i + 1}: ${a.t}`).join('\n') }
      ], s, signal, ui.text).catch(e => { if (signal.aborted) throw e; return ''; });
      res = t ? { m: judge, t } : answers[0];
    }
    ui.text(res.t); ui.status('Council of ' + answers.length + ', final by ' + nice(res.m));
  } else {
    res = await keepTrying(list, msgs, s, signal, ui);
    ui.status(nice(res.m));
  }

  if (s.mode !== 'council') res.draftMs = performance.now() - tAnswer;
  // Skip the double-check if there isn't enough of the round left for it.
  if (s.verify && performance.now() - G.t0 > AI_MS - 15000) { s.verify = false; ui.status(nice(res.m) + ' · no time left to double-check'); }
  if (s.verify) {
    const checker = list.find(m => m.id.split('/')[0] !== res.m.id.split('/')[0]) || list.find(m => m !== res.m);
    if (checker) {
      ui.status(nice(checker) + ' is double-checking…');
      try {
        const r = await runOne(checker, [
          { role: 'system', content: 'You check answers in a fast quiz game. Only the content matters: ignore grammar, typos and style' + (q.kind === 'grammar' ? ', except that this is a grammar question, so grammar counts' : '') + '. If the answer is correct, reply with exactly APPROVED. If it is wrong, reply with only the corrected answer, at most 300 characters.' },
          { role: 'user', content: `Question: ${q.text}\nAnswer: ${res.t}` }
        ], { ...s, effort: 'medium' }, signal);
        if (r && !/^\W*APPROVED\b/i.test(r)) { res = { m: res.m, t: r, fixedBy: checker }; ui.text(r); ui.status(nice(res.m) + ' · fixed by ' + nice(checker)); }
        else ui.status(nice(res.m) + ' · verified by ' + nice(checker));
      } catch (e) { if (signal.aborted) throw e; }
    }
  }
  return res;
}

/* ---------- the AI referee ---------- */
async function aiReferee(q, human, ai, answerer, signal) {
  const pool = rankModels('general', 'medium').filter(m => health(m.id)?.ok !== false);
  const order = [...pool.filter(m => m.id !== answerer?.id), ...pool.filter(m => m.id === answerer?.id)].slice(0, 3);
  const sec = ms => ms == null ? 'no answer' : (ms / 1000).toFixed(1) + 's';
  const prompt = `Question: ${q.text}\n` + (q.answer !== undefined || q.accept ? `Right answer: ${rightAnswer(q)}\n` : '') +
    `HUMAN answered in ${sec(human.ms)}: "${human.text || '(nothing)'}"\nAI answered in ${sec(ai.ms)}: "${ai.text || '(nothing)'}"\n\n` +
    'Rules: the better answer wins. When there is a right answer, a correct answer beats a wrong one. ' +
    (q.kind === 'grammar' ? 'This is a grammar question, so grammar and spelling count. ' : 'Short, casual answers with typos or bad grammar are fine and must not lose points: only being right (or doing the task well) and being fast count. ') +
    (q.kind === 'human' ? 'For this question, the answer that sounds more like a real person typing wins. ' : '') +
    'If both answers are equally good, the faster one wins. If both are wrong or empty, it is a draw. Be fair, do not favour the AI.\n' +
    'Reply with JSON only: {"winner":"human"|"ai"|"draw","reason":"one short sentence"}';
  for (const m of order) {
    try {
      const t = await chat(m, [{ role: 'system', content: 'You are the fair referee of a Human vs AI quiz game.' }, { role: 'user', content: prompt }],
        () => {}, signal, { effort: 'low', max_tokens: m.reasoning ? undefined : 150 });
      const w = (t.match(/"winner"\s*:\s*"(human|ai|draw)"/i) || t.match(/\b(human|ai|draw)\b/i))?.[1]?.toLowerCase();
      if (w) return { vote: w, reason: t.match(/"reason"\s*:\s*"([^"]*)"/i)?.[1] || '', model: m };
    } catch (e) { if (signal.aborted) return null; }
  }
  return null;
}

/* ---------- UI ---------- */
const hBox = $('#hBox'), aBox = $('#aBox'), qCard = $('#qCard');
const secs = ms => ms == null ? '' : (ms / 1000).toFixed(1) + 's';
const sideName = w => w === 'human' ? 'Human' : w === 'ai' ? 'AI' : 'Draw';

function setAiText(t) {
  aBox.textContent = t; aBox.classList.toggle('typing', G.phase === 'answering' && G.ai?.ms == null);
  $('#aCount').textContent = t.length + '/' + LIMIT;
}
const setAiStatus = t => { $('#aStatus').textContent = t; };

function renderScores() {
  $('#hScore').textContent = G.score.human; $('#aScore').textContent = G.score.ai;
}

function renderCard(extra = '') {
  const q = G.q;
  const head = `<div class="qmeta"><span>Round ${G.round || 1}</span><span>First to ${WIN_AT}</span>${q ? `<span>${KIND_NAME[q.kind]}</span>` : ''}</div>`;
  if (G.phase === 'idle') {
    qCard.innerHTML = `${head}<h2>Human vs AI</h2>
      <p class="qsub">A question appears here. Type your answer on the Human side while an AI answers on its side. Then you and an AI referee each say who won. If you agree, that side scores; if not, it's a draw. Equally good answers go to the faster side.</p>
      <button class="primary" id="gStart">${state.models.length ? 'Start match' : 'Add your key in Settings to play'}</button>`;
  } else if (G.phase === 'countdown') {
    qCard.innerHTML = `${head}<div class="count">${extra}</div>`;
  } else if (G.phase === 'over') {
    const w = G.score.human > G.score.ai ? 'You win the match!' : 'The AI wins the match!';
    qCard.innerHTML = `${head}<h2>${w}</h2><p class="qsub">Final score: Human ${G.score.human} – ${G.score.ai} AI</p>${extra}<button class="primary" id="gAgain">Play again</button>`;
  } else {
    // Words in quotes are highlighted so they're easy to spot; sums and short quotes never break across lines.
    const text = q.text.split(/("[^"]+")/).map((p, i) => i % 2
      ? `<span class="qq${p.length <= 16 ? ' nw' : ''}">${esc(p)}</span>`
      : esc(p).replace(/[$]?\d[\d.,]*(?:\s*[+\-−×÷*\/=]\s*[$]?\d[\d.,]*)+/g, m => `<span class="nw">${m}</span>`)).join('');
    qCard.innerHTML = `${head}<div class="qtext"><span>${text}</span></div>` +
      (G.phase === 'answering' ? `<div class="clock" id="gClock">0.0s</div>` : '') + extra;
  }
  qCard.classList.toggle('asking', !!q && !['idle', 'countdown', 'over'].includes(G.phase));
  fitCard();
}

// Size the question so it reads well: as few, wide lines as possible. It uses the largest size that
// fits on 1 line; if that would be too small to read comfortably, it allows 2 lines, then 3, and so on.
const MAX_FONT = 60;
function fitQuestion() {
  const box = qCard.querySelector('.qtext'); if (!box) return;
  const span = box.firstElementChild;
  const ok = (px, maxLines) => {
    box.style.fontSize = px + 'px';
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) return false;
    return Math.round(span.getBoundingClientRect().height / (px * 1.22)) <= maxLines;
  };
  const largest = maxLines => {
    let lo = 11, hi = MAX_FONT + 1;
    if (!ok(lo, maxLines)) return 0;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid, maxLines)) lo = mid; else hi = mid; }
    return lo;
  };
  const readable = Math.max(22, Math.min(34, box.clientWidth / 11));   // comfortable size for this box width
  let size = 0;
  for (let n = 1; n <= 6 && !size; n++) { const f = largest(n); if (f >= readable) size = f; }
  box.style.fontSize = (size || largest(99) || 11) + 'px';
}

/* The middle card keeps one fixed size and never scrolls: only the text inside changes size.
   The small text shrinks (--k) as needed, and the question takes the largest size that fits the space left. */
function fitCard() {
  const box = qCard.querySelector('.qtext');
  const fits = minFont => qCard.scrollHeight <= qCard.clientHeight + 1 &&
    (!box || (box.scrollHeight <= box.clientHeight + 1 && parseFloat(box.style.fontSize) >= minFont));
  // First keep the question at a comfortable 18px or more; only on very small screens go smaller.
  for (const minFont of [18, 11])
    for (let k = 1; k >= .4; k -= .05) {
      qCard.style.setProperty('--k', k.toFixed(2)); fitQuestion();
      if (fits(minFont)) return;
    }
}
new ResizeObserver(() => fitCard()).observe($('.arena'));
addEventListener('resize', () => fitCard());

function checkLines() {
  const q = G.q, h = G.human, a = G.ai;
  const mark = x => x.ok ? '✓' : x.done && x.text ? '✗' : '–';
  let s = '';
  if (q.answer !== undefined || q.accept) s += `<p class="qsub">Right answer: <b>${esc(String(rightAnswer(q)))}</b> · Human ${mark(h)} · AI ${mark(a)}</p>`;
  else if (h.ms != null && a.ms != null) {
    const f = h.ms <= a.ms ? 'Human' : 'AI';
    s += `<p class="qsub">${f} was faster (${secs(Math.min(h.ms, a.ms))} vs ${secs(Math.max(h.ms, a.ms))})</p>`;
  } else if (a.ms == null) s += '<p class="qsub">The AI gave no answer in time.</p>';
  return s;
}

function renderVoting() {
  renderCard(checkLines() + `<p class="vq">Who won this round?</p>
    <div class="votes"><button data-v="human">Human</button><button data-v="draw">Draw</button><button data-v="ai">AI</button></div>
    <p class="hint">The AI referee votes too. If you disagree, it's a draw.</p>`);
}

function renderControls() {
  const s = G.aiCtl ? G.cur : G.manual;
  const locked = G.aiCtl || G.phase === 'countdown' || G.phase === 'answering';
  $('#kbd').classList.toggle('off', hBox.readOnly && G.phase === 'answering');
  $('#gCtl').classList.toggle('ai', G.aiCtl);
  const ctl = $('#aiCtl'); ctl.textContent = 'AI control: ' + (G.aiCtl ? 'ON' : 'OFF'); ctl.setAttribute('aria-pressed', G.aiCtl);
  ctl.disabled = G.phase === 'countdown' || G.phase === 'answering';
  [['#gMode', 'mode'], ['#gEffort', 'effort']].forEach(([id, k]) =>
    $(id).querySelectorAll('button').forEach(b => { b.classList.toggle('on', !!s && b.dataset.v === s[k]); b.disabled = locked; }));
  [['#gVerify', 'verify'], ['#gResearch', 'research']].forEach(([id, k]) => { $(id).setAttribute('aria-pressed', !!s?.[k]); $(id).disabled = locked; });
  const sel = $('#gModel');
  const want = ['auto', ...state.models.map(m => m.id)].join('\n');
  if (sel.dataset.ids !== want) {
    sel.innerHTML = `<option value="auto">Model: best pick</option>` + state.models.map(m => `<option value="${esc(m.id)}">${esc(nice(m))}</option>`).join('');
    sel.dataset.ids = want;
  }
  sel.value = G.aiCtl ? (G.ai?.model?.id || 'auto') : (state.models.some(m => m.id === G.manual.model) ? G.manual.model : 'auto');
  sel.disabled = locked;
  const modeName = { auto: 'Auto', race: 'Race', council: 'Council' };
  $('#gWhy').textContent = G.aiCtl
    ? (G.cur ? `AI picked ${modeName[G.cur.mode]} · ${G.cur.effort} thinking${G.cur.verify ? ' · Verify' : ''}${G.cur.research ? ' · Research' : ''}: ${G.cur.why}.`
             : 'AI control is on: for each question the AI picks the mode, thinking level, Verify, Research and the model.')
    : 'AI control is off: you choose the settings and model. Changes apply from the next question.';
}

/* ---------- the round ---------- */
/* You can type at any time. Text typed before or between rounds is your next answer and carries
   into the round; once you submit, your answer locks until the round is over. */
function setLocked(on) {
  hBox.readOnly = on; hBox.classList.toggle('locked', on);
  $('#hDone').disabled = on || !hBox.value.trim();
  $('#kbd').classList.toggle('off', on && G.phase === 'answering');   // dim only after you've answered this round
}
// Called on the first key after a round: clears the old answer and starts a new one.
function beginDraft() {
  if (!hBox.readOnly) return true;
  if (G.phase === 'answering') return false;            // already answered this round
  hBox.value = ''; G.draft = true; setLocked(false);
  hBox.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
// Done / Enter: submit during a round, otherwise start the next round.
function gameEnter() {
  if (G.phase === 'answering') return submitHuman(false);
  if (G.phase === 'idle' || G.phase === 'result') return startRound();
  if (G.phase === 'over') { const keep = hBox.readOnly ? '' : hBox.value; newMatch(); if (G.draft = !!keep.trim()) { hBox.value = keep; setLocked(false); hBox.dispatchEvent(new Event('input')); } return startRound(); }
}
function resetSides() {
  if (!G.draft) hBox.value = '';
  setLocked(false); hBox.dispatchEvent(new Event('input'));
  $('#hTime').textContent = ''; $('#aTime').textContent = '';
  setAiText(''); setAiStatus('');
  $('#hSide').classList.remove('win'); $('#aSide').classList.remove('win');
}

async function startRound() {
  if (!state.models.length) { openSettings(); $('#modelStatus').textContent = 'Add your key and load models, then come back to play.'; return; }
  closeModels();
  G.round++; G.q = nextQuestion(); G.cur = settingsFor(G.q);
  G.human = { text: '', ms: null, ok: null, done: false }; G.ai = { text: '', ms: null, ok: null, done: false, model: null };
  G.vote = null; G.judgeP = null;
  resetSides();
  G.phase = 'countdown'; renderControls();
  for (const n of ['3', '2', '1']) { renderCard(n); await wait(650); if (G.phase !== 'countdown') return; }

  G.phase = 'answering'; renderCard(); renderControls();
  const ctrl = G.ctrl = new AbortController();
  G.t0 = performance.now();
  hBox.focus();
  G.tick = setInterval(() => { const c = $('#gClock'); if (c) c.textContent = secs(performance.now() - G.t0); }, 100);
  const timeout = setTimeout(() => { if (G.human.ms == null) submitHuman(true); }, ROUND_MS);   // your time limit
  const aiTimeout = setTimeout(() => ctrl.abort(), AI_MS);                                     // the AI's (longer) limit

  // Questions with a right answer are a race: the first correct answer ends the round and wins.
  // A wrong answer doesn't end it (that side is out); if both are wrong it's a draw.
  // Open questions wait for both answers, then go to the vote.
  const exact = G.q.answer !== undefined || !!G.q.accept;
  let endRound; const ended = new Promise(res => { endRound = res; });
  const check = () => {
    if (exact && G.human.ok) return endRound('human');
    if (exact && G.ai.ok) return endRound('ai');
    if (G.human.done && G.ai.done) endRound(null);
  };
  G.humanDone = () => {
    G.human.done = true; G.human.ok = isCorrect(G.q, G.human.text);
    if (exact && G.human.ms != null && !G.human.ok) $('#hTime').textContent += ' ✗ not right';
    check();
  };
  aiAnswer(G.q, G.cur, ctrl.signal, { text: setAiText, status: setAiStatus }).then(r => {
    if (G.ctrl !== ctrl || G.phase !== 'answering') return;
    G.ai.ms = performance.now() - G.t0; G.ai.text = r.t; G.ai.model = r.m; G.ai.ok = isCorrect(G.q, r.t);
    const ms = r.draftMs;   // the model's own speed, without checks, lookups or council steps
    if (ms) G.speed[r.m.id] = Math.round(G.speed[r.m.id] ? G.speed[r.m.id] * .6 + ms * .4 : ms); store.set('speed', G.speed);
    setAiText(r.t); $('#aTime').textContent = '⏱ ' + secs(G.ai.ms) + (exact && !G.ai.ok ? ' ✗ not right' : ''); renderControls();
  }).catch(e => {
    if (G.ctrl !== ctrl || G.phase !== 'answering') return;
    const why = e.name === 'AbortError' ? 'The AI ran out of time (2 minutes).' : friendly(e.message);
    aBox.innerHTML = `<span class="aerr">${esc(why)}</span>`; setAiStatus('Couldn\'t answer');
    aBox.classList.remove('typing');
  }).finally(() => { if (G.ctrl === ctrl) { G.ai.done = true; check(); } });

  const first = await ended;
  clearTimeout(timeout); clearTimeout(aiTimeout); clearInterval(G.tick);
  if (G.ctrl !== ctrl) return;   // a new match started meanwhile
  G.phase = 'scoring';
  if (G.human.ms != null) { G.humanMs = Math.round(G.humanMs * .6 + G.human.ms * .4); store.set('humanMs', G.humanMs); }
  if (first === 'human' && !G.ai.done) { ctrl.abort(); aBox.classList.remove('typing'); setAiStatus('Stopped: Human got it right first.'); }
  if (first === 'ai' && !G.human.done) {
    G.draft = false; setLocked(true);
    $('#hTime').textContent = 'too slow: the AI got it first';
  }
  if (exact) {
    finishRound(first || 'draw', checkLines(), first ? `Point to ${sideName(first)}: right first in ${secs(G[first].ms)}` : 'Draw: neither got it right');
    return;
  }
  G.phase = 'voting'; renderControls(); renderVoting();
  const jc = new AbortController(); G.judgeCtrl = jc;
  G.judgeP = aiReferee(G.q, G.human, G.ai, G.ai.model, jc.signal);
}

function submitHuman(timedOut) {
  if (G.phase !== 'answering' || G.human.ms != null) return;
  if (!timedOut && !hBox.value.trim()) { hBox.focus(); return; }
  G.human.ms = timedOut && !hBox.value.trim() ? null : performance.now() - G.t0;
  G.human.text = hBox.value.trim().slice(0, LIMIT);
  G.draft = false; setLocked(true);
  $('#hTime').textContent = G.human.ms == null ? 'no answer' : '⏱ ' + secs(G.human.ms);
  G.humanDone?.();
}

async function castVote(v) {
  if (G.phase !== 'voting') return;
  G.vote = v; G.phase = 'waiting';
  renderCard(checkLines() + `<p class="qsub">You voted <b>${sideName(v)}</b>. Waiting for the AI referee…</p>`);
  const ref = await G.judgeP;
  if (G.phase !== 'waiting') return;
  const aiV = ref?.vote || 'draw';
  const winner = aiV === v ? v : 'draw';
  const refLine = ref
    ? `AI referee (${esc(nice(ref.model))}) voted <b>${sideName(aiV)}</b>${ref.reason ? ': “' + esc(ref.reason) + '”' : ''}`
    : `The AI referee was unavailable, so the answer check voted <b>${sideName(aiV)}</b>`;
  finishRound(winner, checkLines() + `<p class="qsub">You voted <b>${sideName(v)}</b> · ${refLine}</p>`, winner === 'draw' && aiV !== v ? 'Draw: you disagreed.' : null);
}

function finishRound(winner, lines, verdict) {
  if (winner !== 'draw') { G.score[winner]++; $(winner === 'human' ? '#hSide' : '#aSide').classList.add('win'); }
  renderScores();
  lines += `<p class="verdict-line">${verdict || (winner === 'draw' ? 'Draw!' : `Point to ${sideName(winner)}!`)}</p>`;
  if (G.score.human >= WIN_AT || G.score.ai >= WIN_AT) { G.phase = 'over'; renderCard(lines); }
  else { G.phase = 'result'; renderCard(lines + '<button class="primary" id="gNext">Next round</button>'); }
  renderControls();
}

function newMatch() {
  G.ctrl?.abort(); G.judgeCtrl?.abort(); G.ctrl = null; clearInterval(G.tick);
  G.score = { human: 0, ai: 0 }; G.round = 0; G.phase = 'idle'; G.q = null; G.cur = null; G.ai = null; G.used.clear();
  G.draft = false; resetSides(); renderScores(); renderCard(); renderControls();
}

/* ---------- wiring ---------- */
qCard.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'gStart') startRound();
  else if (b.id === 'gNext') startRound();
  else if (b.id === 'gAgain') { newMatch(); startRound(); }
  else if (b.dataset.v) castVote(b.dataset.v);
});
hBox.addEventListener('input', () => {
  $('#hCount').textContent = hBox.value.length + '/' + LIMIT;
  $('#hDone').disabled = hBox.readOnly || !hBox.value.trim();
  if (!hBox.readOnly && hBox.value.trim() && G.phase !== 'answering') G.draft = true;
});
hBox.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); gameEnter(); return; }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) beginDraft();   // a physical keyboard can start a new answer too
});
$('#hDone').addEventListener('click', () => gameEnter());
$('#hDone').addEventListener('pointerdown', e => e.preventDefault());   // keep focus (and the layout) until the click lands

$('#aiCtl').addEventListener('click', () => {
  G.aiCtl = !G.aiCtl; store.set('aiCtl', G.aiCtl);
  if (G.phase === 'idle' || G.phase === 'over') G.cur = null;
  renderControls();
});
const saveManual = () => { store.set('gManual', G.manual); renderControls(); };
[['#gMode', 'mode'], ['#gEffort', 'effort']].forEach(([id, k]) => $(id).addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  G.manual[k] = b.dataset.v; saveManual();
}));
$('#gVerify').addEventListener('click', () => { G.manual.verify = !G.manual.verify; saveManual(); });
$('#gResearch').addEventListener('click', () => { G.manual.research = !G.manual.research; saveManual(); });
$('#gModel').addEventListener('change', e => { G.manual.model = e.target.value; saveManual(); });
$('#gModel').addEventListener('pointerdown', renderControls);
// Tapping a locked control explains why.
$('#gCtl').addEventListener('click', e => {
  if (G.aiCtl && e.target.closest('.seg, #gVerify, #gResearch') && e.target.id !== 'aiCtl')
    $('#gWhy').textContent = 'AI control is on, so the AI sets these. Turn AI control off to choose them yourself.';
});

/* ---------- switching between the game and the chat ---------- */
const ICON_CHAT = '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z"/></svg>';
const ICON_GAME = '<svg viewBox="0 0 24 24"><rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><path d="M15.5 12h.01M18 13.5h.01" stroke-width="3"/></svg>';
function setView(v) {
  const game = v === 'game';
  document.body.classList.toggle('game-on', game);
  $('#game').hidden = !game;
  $('#viewBtn').innerHTML = game ? ICON_CHAT : ICON_GAME;
  $('#viewBtn').setAttribute('aria-label', game ? 'Switch to chat' : 'Switch to Human vs AI game');
  $('#newChat').setAttribute('aria-label', game ? 'New match' : 'New chat');
  store.set('view', v);
  if (game) { closeModels(); renderControls(); if (G.phase === 'idle') renderCard(); }
}
$('#viewBtn').addEventListener('click', () => setView(document.body.classList.contains('game-on') ? 'chat' : 'game'));
// Keep the Start button and model list in step whenever the app refreshes its models.
const baseRefresh = refreshModels;
refreshModels = function () { baseRefresh(); if (!$('#game').hidden) { if (G.phase === 'idle') renderCard(); renderControls(); } };
$('#closeSettings').addEventListener('click', () => { if (G.phase === 'idle') renderCard(); renderControls(); });

renderScores(); renderCard(); renderControls();
setView(store.get('view', 'game'));
