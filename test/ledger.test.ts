import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, emptyBook, forWriter, learn, score, SHOWN, STORED } from '../src/ledger.ts';
import { day, edit, live, says, status } from './build.ts';

const times = (n: number, ...line: string[]): string[][] => Array.from({ length: n }, () => line);

test('one edit is never enough, however often it says the same thing', async () => {
  const { book } = await live([['+a', '+a', '+a']]);
  assert.equal(status(book, 'a'), 'noted');
  assert.equal(score(book.rules[0]!), 1);
  assert.equal(status((await live([['+a'], ['+a']])).book, 'a'), 'active');
});

test('reading the same edits again changes nothing, so a repeated run is harmless', async () => {
  const lines = [['+a'], ['+a', '+b'], ['-a']];
  const once = await live(lines), twice = await live(lines, { from: once.book });
  assert.deepEqual(twice.book, once.book);
  assert.deepEqual([twice.read, twice.known, twice.changes], [0, 3, []]);
});

test('a rule seen many times still pauses after 2 contradictions and drops after 3', async () => {
  const after = async (n: number) => status((await live([...times(12, '+a'), ...times(n, '-a')])).book, 'a');
  assert.deepEqual([await after(1), await after(2), await after(3)], ['active', 'paused', 'dropped']);
});

test('a contradiction repeated inside one edit is one vote', async () => {
  const { book } = await live([...times(5, '+a'), ['-a', '-a', '-a']]);
  assert.equal(status(book, 'a'), 'active');
});

test('a paused rule goes back to work when the edits support it again', async () => {
  const { book } = await live([...times(2, '+a'), ['-a'], ['+a']]);
  assert.equal(status(book, 'a'), 'active');
});

test('a dropped rule that comes back starts from zero: its old votes are gone', async () => {
  const gone = [...times(5, '+a'), ...times(3, '-a')];
  assert.equal(status((await live([...gone, ['+a']])).book, 'a'), 'noted');
  assert.equal(status((await live([...gone, ['+a'], ['+a']])).book, 'a'), 'active');
});

test('a contradiction of something that is not a rule does not create one', async () => {
  assert.deepEqual((await live([['-a']])).book.rules, []);
});

test('the same habit on two channels is two rules: 1 + 1 is not 2', async () => {
  const { book } = await learn(emptyBook(), [edit(0), edit(1, { channel: 'mail' })], e => says(`+${e.channel}/a`), {}, day(1));
  assert.deepEqual(book.rules.map(r => [r.id, r.log.at(-1)!.status]), [['blog/a', 'noted'], ['mail/a', 'noted']]);
});

test('a weak rule expires after 60 days, on the 61st', async () => {
  const at = async (today: number) => status((await live([['+a']], { today })).book, 'a');
  assert.deepEqual([await at(60), await at(61)], ['noted', 'dropped']);
});

test('an active rule does not expire: once it works, the edits that prove it stop', async () => {
  assert.equal(status((await live(times(2, '+a'), { today: 400 })).book, 'a'), 'active');
});

test('a paused rule gets 60 days from its pause, and a contradiction does not add to them', async () => {
  // Old for-votes only: the pause on day 101 is what the days count from.
  const old = (await live(times(3, '+a'))).book;
  const paused = (await live([['-a'], ['-a']], { from: old, start: 100 })).book;
  assert.equal(status(paused, 'a'), 'paused');
  const at = (from: typeof paused, today: number) => live([], { from, start: 0, today }).then(r => status(r.book, 'a'));
  assert.deepEqual([await at(paused, 161), await at(paused, 162)], ['paused', 'dropped']);

  // Paused on day 6. The next contradiction only pushes an older one out of the five, so the rule stays paused.
  const b = (await live([['+a'], ['+a'], ['-a'], ['+a'], ['+a'], ['+a'], ['-a']])).book;
  const again = (await live([['-a']], { from: b, start: 50 })).book;
  assert.deepEqual([status(b, 'a'), status(again, 'a')], ['paused', 'paused']);
  assert.deepEqual([await at(again, 66), await at(again, 67)], ['paused', 'dropped']);
});

test('opposite rules are never both active, whatever the edits say', async () => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let flips = 0;
  for (let round = 0; round < 300; round++) {
    let book = emptyBook(), last = '';
    for (let i = 0; i < 25; i++) {
      const line = [['+a!b'], ['+b!a'], ['+a!b'], ['+b!a'], ['-a'], ['-b']][next(6)]!;
      book = (await live([line], { from: book, start: i })).book;
      const active = ['a', 'b'].filter(x => status(book, x) === 'active');
      assert.ok(active.length < 2, `round ${round}, edit ${i}`);
      if (active[0] && active[0] !== last) { if (last) flips++; last = active[0]; }
    }
  }
  assert.ok(flips > 100, `the edits changed their mind ${flips} times`);
});

test('the link between opposites works from both sides', async () => {
  // b names a as its opposite; a never named b.
  const { book } = await live([['+a'], ['+a'], ['+b!a'], ['+a']]);
  assert.equal(status(book, 'b'), 'dropped');
});

test('a reading that is for and against the same rule is refused whole', async () => {
  const r = await live([['+a'], ['+c', '+a', '-a'], ['+a']]);
  assert.match(r.stopped!.why, /both for and against blog\/a/);
  assert.equal(status(r.book, 'c'), undefined);
});

test('a clash with a fixed rule goes to the person and is never learned', async () => {
  const fixed = { 'blog/b': 'Always b.' };
  const opposite = await live(times(3, '+a!b'), { fixed }), direct = await live([['-b']], { fixed }), same = await live([['+b']], { fixed });
  assert.deepEqual([opposite.book.rules, opposite.clashes.length, opposite.clashes[0]], [[], 3, { edit: 'e000', fixed: 'blog/b', why: 'because' }]);
  assert.deepEqual([direct.book.rules, direct.clashes.length], [[], 1]);
  assert.deepEqual([same.book.rules, same.clashes], [[], []], 'agreeing with a fixed rule is nothing new');
});

test('when a person fixes a rule, what was learned about it leaves the list', async () => {
  const learned = (await live(times(2, '+a!b', '+c'))).book;
  const opposite = advance(structuredClone(learned), day(3), { 'blog/b': 'Always b.' }), same = advance(structuredClone(learned), day(3), { 'blog/a': 'Always a.' });
  assert.deepEqual(opposite.map(c => [c.rule, c.status, c.why]), [['blog/a', 'dropped', 'it clashes with the fixed rule blog/b']]);
  assert.deepEqual(same.map(c => [c.rule, c.why]), [['blog/a', 'it is a fixed rule now']]);
});

test('a full list drops its weakest rule out loud, never the new one', async () => {
  const names = (n: number, p: string) => Array.from({ length: n }, (_, i) => `+${p}${String(i).padStart(2, '0')}`);
  const strong = names(STORED - 1, 's');
  const r = await live([['+weak'], strong, strong, ['+new']]);
  assert.deepEqual([status(r.book, 'weak'), status(r.book, 'new')], ['dropped', 'noted']);
  assert.match(r.changes.find(c => c.rule === 'blog/weak' && c.status === 'dropped')!.why, /the list was full/);

  // Everything active: an active rule has to go, but one the writer wasn't getting.
  const full = [...strong, '+s99'], a = await live([full, full, ['+new']]);
  const before = forWriter((await live([full, full])).book, 'blog').shown.map(x => x.id);
  const gone = a.changes.filter(c => c.status === 'dropped');
  assert.equal(gone.length, 1);
  assert.ok(!before.includes(gone[0]!.rule));
  assert.equal(status(a.book, 'new'), 'noted');
});

test('one edit with a flood of new rules does not push out what the writer is using', async () => {
  const used = Array.from({ length: SHOWN }, (_, i) => `+u${i}`), flood = Array.from({ length: STORED }, (_, i) => `+f${i}`);
  const { book, changes } = await live([used, used, flood]);
  assert.equal(forWriter(book, 'blog').shown.length, SHOWN);
  assert.ok(changes.every(c => c.status !== 'dropped'));
  // Over the limit for one edit; the next one brings it back.
  const next = await live([['+one-more']], { from: book, start: 3 });
  assert.equal(next.book.rules.filter(r => r.log.at(-1)!.status !== 'dropped').length, STORED);
  assert.equal(forWriter(next.book, 'blog').shown.length, SHOWN);
});

test('learning works on a copy: what was passed in stays as it was', async () => {
  const { book } = await live([['+a']]), before = structuredClone(book);
  await live([], { from: book, today: 300 });
  assert.deepEqual(book, before);
});

test('the list is full per channel: a busy channel does not push out a quiet one', async () => {
  const quiet = (await learn(emptyBook(), [edit(0, { channel: 'mail' })], () => says('+mail/a'), {}, day(0))).book;
  const { changes } = await live([Array.from({ length: STORED }, (_, i) => `+s${i}`)], { from: quiet, start: 1 });
  assert.ok(changes.every(c => c.status !== 'dropped'));
});

test('the writer gets the 15 strongest, and the rest are named as waiting', async () => {
  const names = Array.from({ length: SHOWN + 1 }, (_, i) => `+r${String(i).padStart(2, '0')}`);
  const { book } = await live([names, names, names.slice(1)]);
  const { shown, waiting } = forWriter(book, 'blog');
  assert.equal(shown.length, SHOWN);
  assert.deepEqual(waiting.map(r => r.id), ['blog/r00']);
});

test('one run over months gives the same rules as a run after every edit', async () => {
  const lines = [['+a', '+x'], ['+a'], ['+b!a'], ['+a'], ['-a'], ['+b!a'], ['+c', '+x'], ['+b!a']];
  const { book: once, stopped } = await live(lines, { every: 13 });
  assert.equal(stopped, undefined);
  let book = emptyBook();
  for (const [i, line] of lines.entries()) book = (await live([line], { from: book, start: i * 13 })).book;
  assert.deepEqual(book, once);
  assert.ok(book.rules.some(r => r.log.some(s => /60 days/.test(s.why))), 'the example has to cross an expiry');
});

test('edits are read by date, not in the order of the file', async () => {
  const order: string[] = [];
  await learn(emptyBook(), [edit(5), edit(1), edit(3)], e => { order.push(e.id); return []; }, {}, day(5));
  assert.deepEqual(order, ['e001', 'e003', 'e005']);
});

test('an edit that arrives late counts on the day it is read: the calendar never goes back', async () => {
  const first = (await live([['+a']], { start: 50 })).book;
  const { book } = await learn(first, [edit(10)], () => says('+a'), {}, day(50));
  assert.deepEqual(book.rules[0]!.log.map(s => s.date), [day(50), day(50)]);
});

test('a failed reading stops there: earlier edits count, later ones wait, nothing expires', async () => {
  const edits = [edit(0), edit(1), edit(2)];
  const r = await learn(emptyBook(), edits, e => { if (e.id === 'e001') throw new Error('no answer'); return says('+a'); }, {}, day(300));
  assert.deepEqual(r.stopped, { edit: 'e001', why: 'no answer', left: 2 });
  assert.deepEqual([r.book.read, r.book.clock, status(r.book, 'a')], [['e000'], day(0), 'noted']);
  const resumed = await learn(r.book, edits, () => says('+a'), {}, day(2));
  assert.deepEqual([resumed.read, resumed.known, status(resumed.book, 'a')], [2, 1, 'active']);
});
