import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// This checks what is allowed, not what is forbidden: a public list of names to hide would give them away (ADR 007).
const HOSTS = ['github.com', '127.0.0.1', 'localhost'];

function strangers(text: string): string[] {
  const out: string[] = [];
  for (const [whole, host] of [...text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi), ...text.matchAll(/[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi)]) {
    if (!/\.example$/i.test(host!) && !HOSTS.includes(host!.toLowerCase())) out.push(whole);
  }
  for (const [phone] of text.matchAll(/(?<![\w.])(?:\+|00)\d[\d ()-]{7,}\d/g)) out.push(phone);
  for (const [handle] of text.matchAll(/(?<![\w/`.])@[a-z][\w-]{2,}(?!\/)\b/gi)) out.push(handle);
  return out;
}

test('the check itself notices a real-looking link, email, phone and handle', () => {
  for (const f of ['https:' + '//northgate.co.uk', 'alex@northgate.' + 'com', '+44 7911 ' + '123456', '@' + 'alexmoreno']) assert.equal(strangers(`see ${f} here`).length, 1, f);
  assert.deepEqual(strangers('https://a.example, a@b.example, http://127.0.0.1:9'), []);
});

test('no file in this repo has a link, email, phone or handle from outside it', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n').filter(f => f !== 'package-lock.json' && f !== 'package.json' && !f.startsWith('.github/'));
  assert.ok(files.length > 15);
  for (const f of files) assert.deepEqual(strangers(readFileSync(f, 'utf8')), [], f);
});

