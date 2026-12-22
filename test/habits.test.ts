import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endsWithQuestion, HABIT_NAMES, habitReader, hasEmoji, hasHashtag, hasPhrase } from '../src/habits.ts';
import { edit } from './build.ts';

const read = habitReader(['game changer', "here's the thing"]);
/** Only the votes that a rule on this habit would get. */
const votes = async (draft: string, final: string, habit: string) =>
  (await read(edit(0, { draft, final }), [], {})).filter(o => o.rule.includes(`/${habit}`)).map(o => (o.vote > 0 ? '+' : '-') + o.rule.slice(5));

test('a change is a vote for a rule; leaving it alone only speaks against the opposite', async () => {
  assert.deepEqual(await votes('Hi 🚚', 'Hi', 'emoji'), ['+emoji-none']);
  assert.deepEqual(await votes('Hi', 'Hi 🚚', 'emoji'), ['+emoji-use']);
  assert.deepEqual(await votes('Hi 🚚', 'Hi 🚚', 'emoji'), ['-emoji-none']);
  assert.deepEqual(await votes('Hi', 'Hi', 'emoji'), ['-emoji-use']);
  assert.deepEqual(await votes('Hi', 'Hi #ops', 'hashtags'), ['+hashtags-use']);
  assert.deepEqual(await votes('Hi?', 'Hi.', 'question'), ['+question-drop']);
});

test('every habit names its opposite', async () => {
  const seen = [...await read(edit(0, { draft: 'One two three four five? #x 🚚', final: 'One two.' }), [], {}), ...await read(edit(0, { draft: 'One two.', final: 'One two three four five? #x 🚚' }), [], {})].flatMap(o => (o.vote > 0 ? [o] : []));
  assert.deepEqual(seen.map(o => o.rule.slice(5)).sort(), [...HABIT_NAMES].sort());
  for (const o of seen) if (o.vote === 1) assert.ok(seen.some(x => x.vote === 1 && x.rule === o.opposes && x.opposes === o.rule), o.rule);
});

test('a cut phrase needs the phrase itself, in any case, quote style or line break', () => {
  assert.ok(hasPhrase('It was a Game\nChanger!', 'game changer'));
  assert.ok(hasPhrase('But here’s the thing: no.', "here's the thing"));
  assert.ok(!hasPhrase('two game changers', 'game changer'));
});

test('a phrase the person kept or wrote speaks against cutting it', async () => {
  assert.deepEqual(await votes('A game changer.', 'Better.', 'cut'), ['+cut-game-changer']);
  assert.deepEqual(await votes('A game changer.', 'A real game changer.', 'cut'), ['-cut-game-changer']);
  assert.deepEqual(await votes('Better.', 'A game changer.', 'cut'), ['-cut-game-changer']);
  assert.deepEqual(await votes('Better.', 'Best.', 'cut'), []);
});

test('length needs a clear change: a fifth cut or a quarter added', async () => {
  const w = (n: number) => Array(n).fill('word').join(' ');
  assert.deepEqual(await votes(w(100), w(80), 'length'), ['+length-shorter']);
  assert.deepEqual(await votes(w(100), w(81), 'length'), []);
  assert.deepEqual(await votes(w(100), w(124), 'length'), []);
  assert.deepEqual(await votes(w(100), w(125), 'length'), ['+length-longer']);
  assert.deepEqual(await votes(`${w(8)} #a #b #c`, w(8), 'length'), [], 'dropping hashtags is not writing shorter');
});

test('the closing question is found behind hashtags and emoji, and only at the end', () => {
  for (const s of ['Who?', 'Who? 🚚', 'Who?\n\n#ops #dock', '"Who?"']) assert.ok(endsWithQuestion(s), s);
  for (const s of ['Who? Me.', 'Who? Nobody', 'No. #why']) assert.ok(!endsWithQuestion(s), s);
});

test('what only looks like an emoji or a hashtag is neither', () => {
  for (const s of ['Acme™ ©2026', '3 × 4 → 12', 'no. 7*']) assert.ok(!hasEmoji(s), s);
  for (const s of ['❤️', '🇵🇹', '👍🏽']) assert.ok(hasEmoji(s), s);
  for (const s of ['#1 in class', 'C# code', 'https://a.example/page#top']) assert.ok(!hasHashtag(s), s);
  assert.ok(hasHashtag('(#logística)'));
});
