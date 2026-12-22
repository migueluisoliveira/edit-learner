import type { Edit, Observation, Reader } from './types.ts';

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;
const HASHTAG = /(?<![\p{L}\p{N}_&/#])#\p{L}[\p{L}\p{N}_]*/gu;

const plain = (s: string): string => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
export const slug = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const words = (s: string): number => s.replace(HASHTAG, '').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

export const hasEmoji = (s: string): boolean => EMOJI.test(s);
export const hasHashtag = (s: string): boolean => s.search(HASHTAG) >= 0;
/** Hashtags, emoji and closing quotes after the last sentence don't hide the question. */
export const endsWithQuestion = (s: string): boolean => /\?[^\p{L}\p{N}.!]*$/u.test(s.replace(HASHTAG, ''));
export function hasPhrase(s: string, phrase: string): boolean {
  const escaped = plain(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(plain(s));
}

const HABITS = [
  { has: hasEmoji, what: 'an emoji', out: ['emoji-none', 'No emoji.'], in: ['emoji-use', 'Use an emoji.'] },
  { has: hasHashtag, what: 'hashtags', out: ['hashtags-none', 'No hashtags.'], in: ['hashtags-use', 'Add hashtags.'] },
  { has: endsWithQuestion, what: 'a closing question', out: ['question-drop', "Don't end with a question."], in: ['question-add', 'End with a question.'] },
] as const;
const SHORTER = ['length-shorter', 'Write shorter: drafts get cut by a fifth or more.'] as const;
const LONGER = ['length-longer', 'Write longer: drafts get a quarter or more added.'] as const;

export const HABIT_NAMES: string[] = [...HABITS.flatMap(h => [h.out[0], h.in[0]]), SHORTER[0], LONGER[0]];

/** The offline reader: habits that code can measure, nothing about tone or meaning. */
export function habitReader(phrases: string[]): Reader {
  return ({ channel, draft, final }: Edit): Observation[] => {
    const id = (name: string) => `${channel}/${name}`;
    const out: Observation[] = [];
    for (const h of HABITS) {
      const before = h.has(draft), after = h.has(final);
      if (before !== after) {
        const [rule, other] = after ? [h.in, h.out] : [h.out, h.in];
        out.push({ vote: 1, rule: id(rule[0]), text: rule[1], opposes: id(other[0]), why: after ? `the final adds ${h.what}` : `the final drops ${h.what}` });
      } else {
        // Left as it was: no new rule, but it speaks against the rule that wanted it changed.
        out.push({ vote: -1, rule: id((after ? h.out : h.in)[0]), why: after ? `the final keeps ${h.what}` : `the final still has no ${h.what.replace(/^an? /, '')}` });
      }
    }
    for (const p of phrases) {
      const rule = id(`cut-${slug(p)}`);
      if (hasPhrase(final, p)) out.push({ vote: -1, rule, why: `the final has "${p}"` });
      else if (hasPhrase(draft, p)) out.push({ vote: 1, rule, text: `Don't write "${p}".`, why: `the final cuts "${p}"` });
    }
    const [a, b] = [words(draft), words(final)];
    const why = `${a} words became ${b}`;
    if (b <= a * 0.8) out.push({ vote: 1, rule: id(SHORTER[0]), text: SHORTER[1], opposes: id(LONGER[0]), why });
    else if (b >= a * 1.25) out.push({ vote: 1, rule: id(LONGER[0]), text: LONGER[1], opposes: id(SHORTER[0]), why });
    return out;
  };
}
