/**
 * Lays an article out the way the official PDF does: each clause, with its
 * (a), (b), (i) and (ii) on lines of their own. The words are never changed:
 * joining the lines with a space gives back the paragraph.
 */
export interface ClauseLine {
  text: string;
  /** 0 for the clause itself, 1 for (a), 2 for (i) */
  depth: 0 | 1 | 2;
  /** "a" or "ii". For the clause itself, its number, or null when it has none. */
  label: string | null;
}

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
/** A new line starts after a dash, a semicolon, a comma or "and". A mention such as "Article 99 (2) (d)" does not. */
const AFTER_A_BREAK = /(?:[;,:—.](?:\s+(?:and|or|but))?|\sand)\s*$/;
const DEFINITION = /[;.]\s+(?=“[^”]+”[^;.“]{0,40}\b(?:means?|includes)\b)/g;

export function clauseLines(paragraph: string): ClauseLine[] {
  // The article of definitions is one long sentence. Each meaning starts a line of its own.
  const cuts = paragraph.startsWith('In this Constitution, unless')
    ? [0, ...Array.from(paragraph.matchAll(DEFINITION), match => match.index! + match[0].length), paragraph.length]
    : [0, paragraph.length];
  return cuts.slice(1).flatMap((end, index) => oneClause(paragraph.slice(cuts[index], end)));
}

function oneClause(paragraph: string): ClauseLine[] {
  const lines: ClauseLine[] = [];
  let from = 0;
  let current: Omit<ClauseLine, 'text'> = { depth: 0, label: /^\((\d+)\)/.exec(paragraph)?.[1] ?? null };
  let letter = -1;
  let roman = -1;

  for (const match of Array.from(paragraph.matchAll(/\(([a-z]{1,4})\)/g))) {
    const at = match.index!;
    const label = match[1]!;
    const before = paragraph.slice(from, at);
    const after = paragraph.slice(at);
    const opens = /—\s*$/.test(before)
      || (letter < 0 && label === 'a' && /[a-z]\s+$/.test(before) && !/(?:clause|paragraph|article)s?\s+$/i.test(before) && /[;,]\s+(?:and|or)\s+\(b\)/.test(after));
    if (!opens && !AFTER_A_BREAK.test(before)) continue;

    const code = label.length === 1 ? label.charCodeAt(0) - 97 : -1;
    let depth: 0 | 1 | 2 = 0;
    if (opens && letter >= 0 && label === 'i') { roman = 0; depth = 2; }
    else if (opens && code >= 0) { letter = code; roman = -1; depth = 1; }
    else if (roman >= 0 && label === ROMAN[roman + 1]) { roman += 1; depth = 2; }
    else if (letter >= 0 && code === letter + 1) { letter = code; roman = -1; depth = 1; }
    // Article 234 prints (b) where (d) belongs. It is still a line of its own.
    else if (roman >= 0 && code >= 0 && !/[ivx]/.test(label)) { letter = code; roman = -1; depth = 1; }
    if (!depth) continue;

    lines.push({ ...current, text: before.trim() });
    from = at;
    current = { depth, label };
  }
  lines.push({ ...current, text: paragraph.slice(from).trim() });
  return lines;
}

/** The line a mention names: ["3", "c"] in "Article 144(3)(c)". Falls back to the clause when the letter is not there. */
export function findClauseLine(paragraphs: readonly string[], clauses: readonly string[]): { paragraph: number; line: number } | null {
  if (!clauses.length) return null;
  const numbered = /^\d+$/.test(clauses[0]!);
  const paragraph = numbered
    ? paragraphs.findIndex(text => text.startsWith(`(${clauses[0]})`))
    : 0;
  if (paragraph < 0 || paragraph >= paragraphs.length) return null;
  const lines = clauseLines(paragraphs[paragraph]!);
  let line = 0;
  for (const label of numbered ? clauses.slice(1) : clauses) {
    const found = lines.findIndex((item, index) => index > line - 1 && item.depth > 0 && item.label === label);
    if (found < 0) break;
    line = found;
  }
  return { paragraph, line };
}
