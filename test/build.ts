import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyBook, learn, statusOf, type Learned } from '../src/ledger.ts';
import type { Book, Edit, Fixed, Observation, Reader } from '../src/types.ts';

export const tmp = (): string => mkdtempSync(join(tmpdir(), 'edit-learner-'));
export const day = (n: number): string => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);
export const edit = (n: number, over: Partial<Edit> = {}): Edit => ({ id: `e${String(n).padStart(3, '0')}`, date: day(n), channel: 'blog', draft: 'a draft', final: 'a final', ...over });

/** "+a" speaks for blog/a, "-a" against it, "+a!b" for a as the opposite of b. */
export function says(...codes: string[]): Observation[] {
  return codes.map((c): Observation => {
    const [name, other] = c.slice(1).split('!'), id = (x: string) => (x.includes('/') ? x : `blog/${x}`);
    return c[0] === '-' ? { vote: -1, rule: id(name!), why: 'because' } : { vote: 1, rule: id(name!), text: `Do ${name}.`, why: 'because', ...(other ? { opposes: id(other) } : {}) };
  });
}

/** One edit a day, each saying what its line says. */
export async function live(lines: string[][], { from = emptyBook(), start = 0, every = 1, today = 0, fixed = {} }: { from?: Book; start?: number; every?: number; today?: number; fixed?: Fixed } = {}): Promise<Learned> {
  const edits = lines.map((_, i) => edit(start + i * every));
  const reader: Reader = e => says(...lines[edits.findIndex(x => x.id === e.id)]!);
  return learn(from, edits, reader, fixed, day(Math.max(today, start + (lines.length - 1) * every)));
}
export const status = (b: Book, name: string): string | undefined => { const r = b.rules.find(x => x.id === `blog/${name}`); return r && statusOf(r); };
