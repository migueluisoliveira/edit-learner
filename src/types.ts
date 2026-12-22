export interface Edit {
  id: string;
  /** The day the person finished editing, YYYY-MM-DD. */
  date: string;
  channel: string;
  draft: string;
  final: string;
  /** What the person asked to change on the way from draft to final. Same edit, so no vote of its own. */
  requests?: string[];
}

/** What one edit says about one rule. A reader reports these; it never decides what becomes a rule. */
export type Observation =
  | { vote: 1; rule: string; text: string; opposes?: string; why: string }
  | { vote: -1; rule: string; why: string };

/** Rules set by a person: id to text. They're never learned, and never overruled by an edit. */
export type Fixed = Record<string, string>;

export type Reader = (edit: Edit, live: Rule[], fixed: Fixed) => Observation[] | Promise<Observation[]>;

export type Status = 'noted' | 'active' | 'paused' | 'dropped';

/** One line in a rule's life: a vote from an edit, or a drop the list itself caused. */
export interface Step { date: string; edit?: string; vote?: 1 | -1; status: Status; why: string }

export interface Rule {
  /** channel/name: the same habit on two channels is two rules. */
  id: string;
  text: string;
  opposes?: string;
  log: Step[];
}

export interface Book { version: 1; clock: string; read: string[]; rules: Rule[] }

export interface Change extends Step { rule: string }
export interface Clash { edit: string; fixed: string; why: string }
