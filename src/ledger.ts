import type { Book, Change, Clash, Edit, Fixed, Observation, Reader, Rule, Status, Step } from './types.ts';

export const WINDOW = 5, ACTIVE_AT = 2, WEAK_DAYS = 60, STORED = 40, SHOWN = 15;

export const emptyBook = (): Book => ({ version: 1, clock: '', read: [], rules: [] });
export const statusOf = (r: Rule): Status => r.log.at(-1)!.status;
export const channelOf = (id: string): string => id.slice(0, id.indexOf('/'));

/** Votes from before a drop don't count: a rule that comes back starts from zero. */
const votes = (r: Rule): Step[] => r.log.slice(r.log.findLastIndex(s => s.status === 'dropped') + 1).filter(s => s.vote);
/** Only the newest votes count, so twelve old ones can't outvote a changed mind (ADR 002). */
export const score = (r: Rule): number => votes(r).slice(-WINDOW).reduce((sum, s) => sum + s.vote!, 0);
const lastSeen = (r: Rule): string => votes(r).findLast(s => s.vote === 1)?.date ?? '';
/** When a weak rule's days start: the last edit for it, or the day it paused. A contradiction never restarts them (ADR 003). */
function weakSince(r: Rule): string {
  const paused = r.log[r.log.findLastIndex(s => s.status !== 'paused') + 1]?.date ?? '';
  return paused > lastSeen(r) ? paused : lastSeen(r);
}

export const live = (book: Book, channel: string): Rule[] =>
  book.rules.filter(r => channelOf(r.id) === channel && statusOf(r) !== 'dropped');

const strongestFirst = (a: Rule, b: Rule): number =>
  score(b) - score(a) || lastSeen(b).localeCompare(lastSeen(a)) || (a.id < b.id ? -1 : 1);

/** What the writer gets, and the active rules there was no place for. */
export function forWriter(book: Book, channel: string): { shown: Rule[]; waiting: Rule[] } {
  const active = live(book, channel).filter(r => statusOf(r) === 'active').sort(strongestFirst);
  return { shown: active.slice(0, SHOWN), waiting: active.slice(SHOWN) };
}

const daysBetween = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86_400_000;

function drop(rule: Rule, date: string, why: string, edit?: string): Change {
  const step: Step = { date, ...(edit ? { edit } : {}), status: 'dropped', why };
  rule.log.push(step);
  return { rule: rule.id, ...step };
}

/** Moves the calendar. Weak rules expire; active ones don't, because a rule that works stops producing edits (ADR 003). */
export function advance(book: Book, date: string, fixed: Fixed): Change[] {
  if (date > book.clock) book.clock = date;
  const out: Change[] = [];
  for (const r of book.rules) {
    const status = statusOf(r);
    if (status === 'dropped') continue;
    if (r.id in fixed) out.push(drop(r, book.clock, 'it is a fixed rule now'));
    else if (r.opposes && r.opposes in fixed) out.push(drop(r, book.clock, `it clashes with the fixed rule ${r.opposes}`));
    else if (status !== 'active' && daysBetween(weakSince(r), book.clock) > WEAK_DAYS) out.push(drop(r, book.clock, `no edit for it in ${WEAK_DAYS} days`));
  }
  return out;
}

/** Turns one edit's observations into votes: at most one per rule. */
export function apply(book: Book, edit: Edit, seen: Observation[], fixed: Fixed): { changes: Change[]; clashes: Clash[] } {
  const clashes = new Map<string, Clash>();
  const cast = new Map<string, { vote: 1 | -1; why: string; text?: string; opposes?: string }>();
  const vote = (id: string, v: 1 | -1, why: string, more: { text?: string; opposes?: string } = {}) => {
    const had = cast.get(id);
    if (had && had.vote !== v) throw new Error(`the reading votes both for and against ${id}`);
    if (!had) cast.set(id, { vote: v, why, ...more });
  };
  const find = (id: string) => book.rules.find(r => r.id === id);

  for (const o of seen) {
    const opposes = o.vote === 1 ? o.opposes ?? find(o.rule)?.opposes : undefined;
    const broken = o.vote === -1 ? o.rule : opposes;
    if (broken && broken in fixed) { clashes.set(broken, { edit: edit.id, fixed: broken, why: o.why }); continue; }
    if (o.rule in fixed) continue;
    if (o.vote === -1) { vote(o.rule, -1, o.why); continue; }
    vote(o.rule, 1, o.why, { text: o.text, ...(opposes ? { opposes } : {}) });
    for (const other of book.rules) if (other.id === opposes || other.opposes === o.rule) vote(other.id, -1, o.why);
  }

  const changes: Change[] = [], added = new Set<string>();
  for (const [id, v] of cast) {
    let rule = find(id);
    const before = rule && statusOf(rule) !== 'dropped' ? statusOf(rule) : undefined;
    if (!before) {
      if (v.vote === -1) continue; // nothing there to contradict
      if (!rule) book.rules.push(rule = { id, text: v.text!, log: [] });
      added.add(id);
    }
    if (v.opposes) rule!.opposes = v.opposes;
    const step: Step = { date: book.clock, edit: edit.id, vote: v.vote, status: 'noted', why: v.why };
    rule!.log.push(step);
    const n = score(rule!);
    step.status = n >= ACTIVE_AT ? 'active' : n <= 0 ? 'dropped' : before === 'active' || before === 'paused' ? 'paused' : 'noted';
    if (step.status !== before) changes.push({ rule: id, ...step });
  }

  // Full list: the weakest rule the writer doesn't see makes room, never one this edit just added (ADR 004).
  for (let all = live(book, edit.channel); all.length > STORED; all = live(book, edit.channel)) {
    const { shown } = forWriter(book, edit.channel);
    const weakest = all.filter(r => !shown.includes(r) && !added.has(r.id)).sort(strongestFirst).at(-1);
    if (!weakest) break;
    changes.push(drop(weakest, book.clock, `the list was full (${STORED}) and this was the weakest rule`, edit.id));
  }
  book.read.push(edit.id);
  return { changes, clashes: [...clashes.values()] };
}

export interface Learned { book: Book; read: number; known: number; changes: Change[]; clashes: Clash[]; stopped?: { edit: string; why: string; left: number } }

/** Reads new edits in date order. An edit counts in full or not at all, and a failed reading stops the run there, so the order holds. */
export async function learn(start: Book, edits: Edit[], reader: Reader, fixed: Fixed, today: string): Promise<Learned> {
  const fresh = edits.filter(e => !start.read.includes(e.id)).sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
  const out: Learned = { book: structuredClone(start), read: 0, known: edits.length - fresh.length, changes: [], clashes: [] };
  for (const edit of fresh) {
    const next = structuredClone(out.book);
    try {
      const expired = advance(next, edit.date, fixed);
      const { changes, clashes } = apply(next, edit, await reader(edit, live(next, edit.channel), fixed), fixed);
      out.changes.push(...expired, ...changes);
      out.clashes.push(...clashes);
    } catch (e) {
      // No move to today either: the unread edits may support a rule that would expire.
      return { ...out, stopped: { edit: edit.id, why: (e as Error).message, left: fresh.length - out.read } };
    }
    out.book = next;
    out.read++;
  }
  out.changes.push(...advance(out.book, today, fixed));
  return out;
}
