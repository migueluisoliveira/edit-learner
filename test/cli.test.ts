import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tmp } from './build.ts';

const EXAMPLE = JSON.parse(readFileSync('examples/learner.json', 'utf8'));
function setup(over: object = {}) {
  const dir = tmp(), config = join(dir, 'learner.json'), store = join(dir, 'store.json');
  writeFileSync(config, JSON.stringify({ ...EXAMPLE, ...over }));
  const cli = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args, '--config', config], { encoding: 'utf8' });
  return { dir, store, cli, learn: (...more: string[]) => cli('learn', 'examples/edits.json', '--today', '2026-06-30', ...more) };
}

test('every command in the README prints what the README says', () => {
  const s = setup();
  let checked = 0;
  for (const [, block] of readFileSync('README.md', 'utf8').matchAll(/```\n(\$ edit-learner [\s\S]*?)\n```/g)) {
    const [command, ...shown] = block!.split('\n');
    const out = s.cli(...command!.replace('$ edit-learner ', '').replace(/ --config \S+/, '').split(' '));
    assert.equal(out.status, 0, out.stderr);
    // " ..." stands for left-out lines; everything else has to be there, in order.
    let rest = out.stdout.trimEnd().split('\n'), skipping = false;
    for (const line of shown) {
      if (line === ' ...') { skipping = true; continue; }
      const at = rest.indexOf(line);
      assert.ok(skipping ? at >= 0 : at === 0, `${command}: "${line}"`);
      rest = rest.slice(at + 1);
      skipping = false;
    }
    assert.ok(skipping || !rest.length, `${command}: the README leaves out "${rest[0]}"`);
    checked++;
  }
  assert.ok(checked >= 3);
});

test('a second run over the same edits leaves the store as it was', () => {
  const s = setup();
  s.learn();
  const before = readFileSync(s.store, 'utf8'), again = s.learn();
  assert.match(again.stdout, /^0 edits read, 14 already known\n\nNow\n/);
  assert.equal(readFileSync(s.store, 'utf8'), before);
});

test('rules prints only rules on stdout, so it can go straight into a prompt', () => {
  const s = setup();
  s.learn();
  const out = s.cli('rules', 'linkedin');
  assert.ok(out.stdout.trim().split('\n').every(l => l.startsWith('- ')), out.stdout);
  const none = s.cli('rules', 'podcast');
  assert.deepEqual([none.status, none.stdout, none.stderr], [0, '', 'no active rules for podcast\n']);
});

test('active rules past the 15 are named, in the report and next to the rules', () => {
  const phrases = Array.from({ length: 16 }, (_, i) => `phrase${String(i).padStart(2, '0')}`), s = setup({ phrases });
  const edits = [1, 2].map(n => ({ id: `e${n}`, date: `2026-06-0${n}`, channel: 'blog', draft: `Keep these words here. ${phrases.join(' ')}`, final: 'Keep these words here.' }));
  writeFileSync(join(s.dir, 'edits.json'), JSON.stringify(edits));
  assert.match(s.cli('learn', join(s.dir, 'edits.json'), '--today', '2026-06-30').stdout, /waiting: the writer gets 15 per channel\nblog\/\S+\nblog\/\S+\n/);
  const rules = s.cli('rules', 'blog');
  assert.equal(rules.stdout.trim().split('\n').length, 15);
  assert.match(rules.stderr, /waiting for a place: blog\/\S+, blog\/\S+\n/);
});

test('a fixed rule the offline reader can not check is named, so nobody counts on it', () => {
  const s = setup({ fixed: { 'linkedin/no-client-names': 'Never name a client.', 'linkedin/emoji-none': 'No emoji.' } });
  assert.match(s.learn().stdout, /Fixed rules this reader can't check\nlinkedin\/no-client-names\n\nNow/);
});

test('exit codes: 1 wrong use, 2 something failed, and neither writes a store', () => {
  const s = setup({ model: { url: 'http://127.0.0.1:9', name: 'x', keyEnv: 'EDIT_LEARNER_TEST_KEY_UNSET' } });
  for (const args of [[], ['learn'], ['teach', 'x'], ['rules', 'a', 'b'], ['learn', 'examples/edits.json', '--today', '2026-13-01'], ['learn', 'examples/edits.json', '--reader', 'magic'], ['learn', 'examples/edits.json', '--reader', 'model'], ['rules', 'x', '--oops']]) {
    assert.equal(s.cli(...args).status, 1, args.join(' '));
  }
  assert.match(s.learn('--reader', 'model').stderr, /EDIT_LEARNER_TEST_KEY_UNSET is not set/);
  assert.match(s.cli('rules', 'linkedin').stderr, /no rules yet/);
  assert.equal(s.cli('learn', 'no-such-file.json').status, 2);
  assert.ok(!existsSync(s.store));
});

test('a model that does not answer: exit 2, the report still prints, the edits stay unread', () => {
  const s = setup({ model: { url: 'http://127.0.0.1:9', name: 'x' } });
  const out = s.learn('--reader', 'model');
  assert.equal(out.status, 2);
  assert.match(out.stdout, /^0 edits read/);
  assert.match(out.stderr, /Stopped at li-01[\s\S]*14 edits are still unread/);
  assert.deepEqual(JSON.parse(readFileSync(s.store, 'utf8')).read, []);
});
