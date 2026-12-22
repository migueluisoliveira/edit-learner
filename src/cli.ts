#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isDate, loadBook, loadConfig, loadEdits, saveBook } from './files.ts';
import { HABIT_NAMES, habitReader } from './habits.ts';
import { channelOf, forWriter, learn, live, SHOWN, statusOf, type Learned } from './ledger.ts';
import { modelReader } from './model.ts';
import type { Config } from './files.ts';
import type { Reader, Rule } from './types.ts';

const USAGE = `edit-learner learn <edits.json>   --config learner.json [--reader habits|model] [--today YYYY-MM-DD]
edit-learner rules <channel>      --config learner.json
edit-learner history <rule>       --config learner.json

  learn    read new edits, update the rules, say what changed
  rules    the active rules of one channel, as text for the writer's prompt
  history  every step in the life of one rule, with the edit behind it

  --reader  habits (default): offline, measures what code can measure. model: one call per new edit to the endpoint in the config`;

class Misuse extends Error {}
const table = (rows: string[][]): string[] => rows.map(r => r.map((c, i) => (i < r.length - 1 ? c.padEnd(Math.max(...rows.map(x => x[i]!.length))) : c)).join('  ').trimEnd());

function report(r: Learned, cfg: Config, readerName: string): string {
  const channels = [...new Set(r.book.rules.map(x => channelOf(x.id)))].sort();
  const waiting = channels.flatMap(c => forWriter(r.book, c).waiting);
  const unmeasured = readerName === 'habits' ? Object.keys(cfg.fixed).filter(id => !HABIT_NAMES.includes(id.slice(id.indexOf('/') + 1))) : [];
  const count = (c: string, s: string) => live(r.book, c).filter(x => statusOf(x) === s).length;
  const part = (title: string, lines: string[]) => (lines.length ? ['', title, ...lines] : []);
  return [
    `${r.read} edits read${r.known ? `, ${r.known} already known` : ''}`,
    ...part('Changed', table(r.changes.map(c => [c.date, c.edit ?? '-', c.status, c.rule, c.status === 'dropped' ? c.why : '']))),
    ...part('Clashes with a fixed rule: not learned, your call', table(r.clashes.map(c => [c.edit, c.fixed, `"${cfg.fixed[c.fixed]}"`, c.why]))),
    ...part(`Active, but waiting: the writer gets ${SHOWN} per channel`, waiting.map(x => x.id)),
    ...part("Fixed rules this reader can't check", unmeasured),
    ...part('Now', table(channels.map(c => [c, `${count(c, 'active')} active, ${count(c, 'paused')} paused, ${count(c, 'noted')} noted`]))),
  ].join('\n');
}

const history = (r: Rule): string => [`${r.id}  "${r.text}"`, '',
  ...table(r.log.map(s => [s.date, s.edit ?? '-', s.vote ? (s.vote > 0 ? 'for' : 'against') : '', s.status, s.why]))].join('\n');

function reader(name: string, cfg: Config): Reader {
  if (name === 'habits') return habitReader(cfg.phrases);
  if (name !== 'model') throw new Misuse('--reader is habits or model');
  if (!cfg.model) throw new Misuse('--reader model needs "model" in the config');
  const { keyEnv } = cfg.model, key = keyEnv ? process.env[keyEnv] : undefined;
  if (keyEnv && !key) throw new Misuse(`${keyEnv} is not set`);
  return modelReader(cfg.model, key);
}

async function main(): Promise<number> {
  let args;
  try {
    args = parseArgs({ allowPositionals: true, options: { config: { type: 'string' }, reader: { type: 'string' }, today: { type: 'string' }, help: { type: 'boolean' } } });
  } catch (e) { throw new Misuse((e as Error).message); }
  const { values: v, positionals: [cmd, what, ...rest] } = args;
  if (v.help) return console.log(USAGE), 0;
  if (!v.config || !what || rest.length || !['learn', 'rules', 'history'].includes(cmd!)) throw new Misuse(USAGE);
  const cfg = loadConfig(v.config);

  if (cmd === 'learn') {
    const today = v.today ?? new Date().toISOString().slice(0, 10);
    if (!isDate(today)) throw new Misuse('--today must be YYYY-MM-DD');
    const name = v.reader ?? 'habits', read = reader(name, cfg);
    const result = await learn(loadBook(cfg.store), loadEdits(what, today), read, cfg.fixed, today);
    saveBook(cfg.store, result.book);
    console.log(report(result, cfg, name));
    if (!result.stopped) return 0;
    const { edit, why, left } = result.stopped;
    console.error(`\nStopped at ${edit}: ${why}\nNothing from it was counted. ${left} edits are still unread, and the next run starts there.`);
    return 2;
  }

  if (!existsSync(cfg.store)) throw new Error(`no rules yet: ${cfg.store} doesn't exist`);
  const book = loadBook(cfg.store);
  if (cmd === 'history') {
    const rule = book.rules.find(r => r.id === what);
    if (!rule) throw new Error(`no rule "${what}". Known: ${book.rules.map(r => r.id).join(', ') || 'none'}`);
    console.log(history(rule));
    return 0;
  }
  // Only the rules go to stdout, so it can be piped straight into a prompt.
  const { shown, waiting } = forWriter(book, what);
  for (const r of shown) console.log(`- ${r.text}`);
  if (!shown.length) console.error(`no active rules for ${what}`);
  if (waiting.length) console.error(`waiting for a place: ${waiting.map(r => r.id).join(', ')}`);
  return 0;
}

main().then(code => { process.exitCode = code; }, (e: unknown) => {
  console.error((e as Error).message);
  process.exitCode = e instanceof Misuse ? 1 : 2;
});
