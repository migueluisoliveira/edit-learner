import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadBook, loadConfig, loadEdits, saveBook } from '../src/files.ts';
import { edit, live, tmp } from './build.ts';

const file = (content: unknown): string => {
  const path = join(tmp(), 'f.json');
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
};

test('the rules survive a save, and no temporary file stays behind', async () => {
  const { book } = await live([['+a!b'], ['-a'], ['+c']]), path = join(tmp(), 'store.json');
  saveBook(path, book);
  assert.deepEqual(loadBook(path), book);
  assert.deepEqual(readdirSync(join(path, '..')), ['store.json']);
});

test('a damaged store stops the run instead of starting over from nothing', async () => {
  const { book } = await live([['+a']]);
  const text = JSON.stringify(book);
  assert.throws(() => loadBook(file(text.slice(0, -20))), /isn't valid JSON/);
  for (const bad of ['[]', '{}', text.replace('"noted"', '"note"'), text.replace('"vote":1', '"vote":7'), text.replace('"read":["e000"]', '"read":[null]'), text.replace(/"log":\[.*?\]/, '"log":[]')]) {
    assert.notEqual(bad, text);
    assert.throws(() => loadBook(file(bad)), /not a rules file, or damaged/, bad);
  }
  assert.deepEqual(loadBook(join(tmp(), 'none.json')).rules, [], 'no file yet is a first run');
});

test('an edits file with a mistake is refused before anything is counted', () => {
  const bad = (over: object, why: RegExp) => assert.throws(() => loadEdits(file([{ ...edit(0), ...over }]), '2026-06-30'), why);
  bad({ date: '2026-02-31' }, /date must be/);
  bad({ date: '2026-07-01' }, /after today/); // a typo in the year would expire every weak rule
  bad({ channel: 'Blog posts' }, /channel must be/);
  bad({ final: ' ' }, /needs a draft and a final/);
  bad({ request: ['shorter'] }, /unknown key "e000: request"/);
  bad({ requests: 'shorter' }, /requests must be a list/);
  bad({ id: '' }, /edit 1 has no id/);
  assert.equal(loadEdits(file([edit(0)]), '2026-06-30').length, 1);
});

test('the same edit listed twice is refused: a change request belongs inside its edit', () => {
  assert.throws(() => loadEdits(file([edit(0), edit(0, { final: 'other' })]), '2026-06-30'), /listed twice.*"requests"/);
});

test('a config mistake that would fail silently later stops the start', () => {
  const bad = (j: object, why: RegExp) => assert.throws(() => loadConfig(file({ store: 's.json', ...j })), why);
  bad({ phrase: [] }, /unknown key "phrase"/);
  bad({ fixed: { 'hashtags-none': 'No hashtags.' } }, /must be "channel\/rule"/);
  bad({ store: '' }, /store must be/);
  bad({ phrases: 'x' }, /phrases must be/);
  bad({ model: { url: 'localhost', name: 'x' } }, /needs a url and a name/);
  bad({ model: { url: 'http://localhost', name: 'x', key: 'secret' } }, /unknown key "model.key"/);
  const path = file({ store: 's.json' });
  assert.equal(loadConfig(path).store, join(path, '..', 's.json'));
});

test('the example files load', () => {
  const edits = loadEdits('examples/edits.json', '2026-06-30');
  assert.equal(edits.length, 14);
  assert.ok(loadConfig('examples/learner.json').phrases.length);
});
