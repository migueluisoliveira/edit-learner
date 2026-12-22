import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { emptyBook } from './ledger.ts';
import type { Book, Edit, Fixed } from './types.ts';

export interface Config { store: string; fixed: Fixed; phrases: string[]; model?: { url: string; name: string; keyEnv?: string } }

const RULE_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
/** Round trip, because Date.parse accepts 2026-02-31 and moves it to March. */
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

function readJson(path: string): unknown {
  const text = readFileSync(path, 'utf8');
  try { return JSON.parse(text); } catch (e) { throw new Error(`${path} isn't valid JSON: ${(e as Error).message}`); }
}

function checker(path: string) {
  const need = (ok: unknown, why: string): void => { if (!ok) throw new Error(`${path}: ${why}`); };
  const only = (o: Record<string, unknown>, keys: string[], where = ''): void => { for (const k of Object.keys(o)) need(keys.includes(k), `unknown key "${where}${k}"`); };
  return { need, only };
}

export function loadConfig(path: string): Config {
  const j = readJson(path) as Record<string, any>, { need, only } = checker(path);
  need(isObject(j), 'must be an object');
  only(j, ['store', 'fixed', 'phrases', 'model']);
  need(isText(j.store), 'store must be the path of the rules file');
  const fixed = j.fixed ?? {}, phrases = j.phrases ?? [];
  need(isObject(fixed), 'fixed must be { "channel/rule": "text" }');
  for (const [id, text] of Object.entries(fixed)) need(RULE_ID.test(id) && isText(text), `fixed rule "${id}" must be "channel/rule": "text"`);
  need(isTexts(phrases), 'phrases must be a list of texts');
  if (j.model !== undefined) {
    need(isObject(j.model), 'model must be { url, name, keyEnv }');
    only(j.model, ['url', 'name', 'keyEnv'], 'model.');
    need(isText(j.model.url) && /^https?:\/\//.test(j.model.url) && isText(j.model.name), 'model needs a url and a name');
    need(j.model.keyEnv === undefined || isText(j.model.keyEnv), 'model.keyEnv must be the name of an environment variable');
  }
  return { store: resolve(dirname(path), j.store), fixed: fixed as Fixed, phrases, ...(j.model ? { model: j.model } : {}) };
}

export function loadEdits(path: string, today: string): Edit[] {
  const j = readJson(path), { need, only } = checker(path), ids = new Set<string>();
  need(Array.isArray(j), 'must be a list of edits');
  for (const [i, e] of (j as Record<string, unknown>[]).entries()) {
    need(isObject(e) && isText(e.id), `edit ${i + 1} has no id`);
    const id = e.id as string;
    only(e, ['id', 'date', 'channel', 'draft', 'final', 'requests'], `${id}: `);
    need(!ids.has(id), `${id} is listed twice. A change request goes inside its edit, under "requests"`);
    ids.add(id);
    need(isDate(e.date), `${id}: date must be YYYY-MM-DD`);
    need((e.date as string) <= today, `${id}: dated ${e.date}, after today (${today})`);
    need(typeof e.channel === 'string' && /^[a-z0-9-]+$/.test(e.channel), `${id}: channel must be lowercase letters, digits and dashes`);
    need(isText(e.draft) && isText(e.final), `${id}: needs a draft and a final`);
    need(e.requests === undefined || isTexts(e.requests), `${id}: requests must be a list of texts`);
  }
  return j as Edit[];
}

/** A damaged store stops the run: starting over from an empty one would forget every rule. */
export function loadBook(path: string): Book {
  if (!existsSync(path)) return emptyBook();
  const j = readJson(path) as Book, { need } = checker(path);
  const damaged = 'not a rules file, or damaged';
  need(isObject(j) && j.version === 1 && (j.clock === '' || isDate(j.clock)) && Array.isArray(j.read) && j.read.every(isText) && Array.isArray(j.rules), damaged);
  for (const r of j.rules) {
    need(isObject(r) && RULE_ID.test(r.id) && isText(r.text) && (r.opposes === undefined || isText(r.opposes)) && Array.isArray(r.log) && r.log.length, damaged);
    for (const s of r.log) need(isObject(s) && isDate(s.date) && ['noted', 'active', 'paused', 'dropped'].includes(s.status) && [1, -1, undefined].includes(s.vote) && typeof s.why === 'string', damaged);
  }
  return j;
}

/** Rules and the list of read edits go in one file with one rename, so neither can be saved without the other (ADR 001). */
export function saveBook(path: string, book: Book): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(book, null, 1) + '\n');
  renameSync(tmp, path);
}
