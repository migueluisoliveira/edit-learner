import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { emptyBook, learn, live as liveRules } from '../src/ledger.ts';
import { modelReader } from '../src/model.ts';
import { day, edit, live, status } from './build.ts';

// A local server in place of the model: it gives the next prepared answer and keeps what it was asked.
interface Answer { content?: string; finish?: string; http?: number }
const answers: Answer[] = [], asked: { auth?: string; path?: string; body: any; input: any }[] = [];
const server = createServer((req, res) => {
  let text = '';
  req.on('data', d => { text += d; }).on('end', () => {
    const body = JSON.parse(text), a = answers.shift()!;
    asked.push({ auth: req.headers.authorization, path: req.url, body, input: JSON.parse(body.messages[1].content) });
    res.writeHead(a.http ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ finish_reason: a.finish ?? 'stop', message: { content: a.content } }] }));
  });
});
await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
after(() => server.close());
const reader = modelReader({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`, name: 'test-model' }, 'k');

const reply = (...observations: object[]): Answer => ({ content: JSON.stringify({ observations }) });
const isNew = (text: string, opposes?: string) => ({ vote: 'for', new: text, opposes: opposes ?? null, why: 'it changed' });
function run(list: Answer[], { from = emptyBook(), fixed = {} } = {}) {
  answers.splice(0, Infinity, ...list); asked.length = 0;
  const start = from.read.length;
  return learn(from, list.map((_, i) => edit(start + i, { requests: ['Shorter.'] })), reader, fixed, day(start + list.length));
}

test('the model reports, code counts: a new rule, seen again, then contradicted', async () => {
  const r = await run([reply(isNew('Name the person.')), reply({ vote: 'for', rule: 'blog/name-the-person', why: 'again' }), reply({ vote: 'against', rule: 'blog/name-the-person', why: 'no name' })]);
  assert.deepEqual(r.changes.map(c => c.status), ['noted', 'active', 'paused']);
  assert.equal(asked.length, 3, 'one call per edit');
  assert.deepEqual([asked[0]!.path, asked[0]!.auth, asked[0]!.body.model], ['/v1/chat/completions', 'Bearer k', 'test-model']);
  assert.deepEqual(asked[1]!.input, { draft: 'a draft', final: 'a final', requests: ['Shorter.'], rules: { 'blog/name-the-person': 'Name the person.' }, fixed: {} });
});

test('a known rule reported as new still counts for the known one', async () => {
  const { book } = await run([reply(isNew('Name the person.')), reply(isNew('name the person'))]);
  assert.deepEqual([book.rules.length, status(book, 'name-the-person')], [1, 'active']);
});

test('opposites the model reports are votes against each other', async () => {
  const { book } = await run([reply(isNew('Use names.')), reply({ vote: 'for', rule: 'blog/use-names', why: 'x' }), reply(isNew('Leave names out.', 'blog/use-names')), reply({ vote: 'for', rule: 'blog/leave-names-out', why: 'x' })]);
  assert.deepEqual([status(book, 'use-names'), status(book, 'leave-names-out')], ['dropped', 'active']);
});

test('the model sees the fixed rules of this channel only, and a clash is not learned', async () => {
  const fixed = { 'blog/no-names': 'Never name a client.', 'mail/other': 'Something else.' };
  const r = await run([reply(isNew('Name the client.', 'blog/no-names'))], { fixed });
  assert.deepEqual(asked[0]!.input.fixed, { 'blog/no-names': 'Never name a client.' });
  assert.deepEqual([r.book.rules, r.clashes.map(c => c.fixed)], [[], ['blog/no-names']]);
});

test('a reply that can not be trusted changes nothing at all', async () => {
  const from = (await live([['+a'], ['+a']])).book;
  const good = isNew('Good rule.');
  const bad: [Answer, RegExp][] = [
    [{ ...reply(good), finish: 'length' }, /stopped early \(length\)/],
    [{ content: '{"observations":[' }, /not JSON/],
    [{ content: 'null' }, /no list/],
    [{ content: '{"rules":[]}' }, /no list/],
    [reply(good, { vote: 'for', rule: 'blog/made-up', why: 'x' }), /unknown rule "blog\/made-up"/],
    [reply(good, isNew('Other.', 'blog/made-up')), /unknown rule "blog\/made-up"/],
    [reply(good, { vote: 'maybe', rule: 'blog/a', why: 'x' }), /neither for nor against/],
    [reply(good, { vote: 'against', rule: 'blog/a' }), /without a reason/],
    [reply(good, isNew('Two\nlines.')), /one short line/],
    [reply(good, isNew('x'.repeat(121))), /one short line/],
    [reply(good, isNew('...')), /one short line/],
    [reply(...Array(11).fill(good)), /at most 10/],
    [{ http: 500 }, /HTTP 500/],
  ];
  for (const [answer, why] of bad) {
    const r = await run([answer], { from });
    assert.match(r.stopped?.why ?? 'not refused', why);
    assert.deepEqual(r.book, from, String(why));
  }
});

test('JSON inside a code fence is still JSON', async () => {
  const { book } = await run([{ content: '```json\n{"observations":[]}\n```' }]);
  assert.deepEqual([book.read.length, liveRules(book, 'blog')], [1, []]);
});
