/**
 * Finds every mention of another part of the Constitution inside its own text:
 * "Article 97", "Articles 95 and 96", "Articles 109 to 113", "97(1)(c)",
 * "Chapter Six". Each one knows its target.
 *
 * "This Article", "clause (2)" and "Part 4" stay inside the page, and an
 * article of any other law gets no link. A number with no matching article or
 * chapter comes back with a null target, so it is shown as plain text.
 */
import { CONSTITUTION_META, findChapterForArticle } from '@/data/constitution';

export type ReferenceTarget =
  | {
      kind: 'article';
      articleNumber: number;
      chapterNumber: number;
      /** ["3", "c"] for "Article 144(3)(c)". Empty when no clause is named. */
      clauses: string[];
    }
  | { kind: 'chapter'; chapterNumber: number };

export interface FoundReference {
  start: number;
  end: number;
  target: ReferenceTarget | null;
}

const CHAPTER_WORDS = [
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
];
const NUMBER = `\\d{1,3}(?!\\d)|(?:${CHAPTER_WORDS.join('|')})\\b`;
const CLAUSES = '(?:\\s?\\([a-z0-9]{1,4}\\))*';

// "Article 97(1)(c)" or "Chapter Six".
const NAMED = new RegExp(`\\b(Articles?|Chapters?)\\s+(${NUMBER})(${CLAUSES})`, 'gi');
// ", 154" or " and 98(1)" or " to 113", right after another number. A clause
// may sit between them: "Articles 97(1)(c) and 98(1)(b), (c) and (d)".
const NEXT = new RegExp(`^(?:,\\s+(?:and|or)\\s+|,\\s*|\\s+(?:and|or|to)\\s+)(${NUMBER})(${CLAUSES})`, 'i');
// "under 177(1)(b)": the official text leaves out the word "Article" twice.
const BARE = /\b(?:under|in)\s+(\d{1,3})((?:\([a-z0-9]{1,4}\))+)/g;
// "Article 2 of the Universal Declaration" belongs to another document.
const OTHER_LAW = /^\s+of\s+(?:the\s+)?(?!(?:this\s+)?Constitution\b)[A-Z]/;

function clauseList(text: string): string[] {
  return Array.from(text.matchAll(/\(([a-z0-9]+)\)/gi), match => match[1]!);
}

function toTarget(isChapter: boolean, number: string, clauses: string): ReferenceTarget | null {
  const word = CHAPTER_WORDS.indexOf(number.toLowerCase());
  const value = word >= 0 ? word + 1 : Number(number);
  if (isChapter) {
    return CONSTITUTION_META.some(chapter => chapter.number === value)
      ? { kind: 'chapter', chapterNumber: value }
      : null;
  }
  const chapter = word < 0 && findChapterForArticle(value);
  return chapter
    ? { kind: 'article', articleNumber: value, chapterNumber: chapter.number, clauses: clauseList(clauses) }
    : null;
}

export function findReferences(text: string): FoundReference[] {
  const found: FoundReference[] = [];

  for (const match of Array.from(text.matchAll(NAMED))) {
    const isChapter = /^chapter/i.test(match[1]!);
    const group: FoundReference[] = [];
    let end = match.index! + match[0].length;
    group.push({ start: match.index!, end, target: toTarget(isChapter, match[2]!, match[3]!) });

    for (;;) {
      const next = NEXT.exec(text.slice(end));
      if (!next) break;
      const start = end + next[0].length - next[1]!.length - next[2]!.length;
      end += next[0].length;
      group.push({ start, end, target: toTarget(isChapter, next[1]!, next[2]!) });
    }
    if (!OTHER_LAW.test(text.slice(end))) found.push(...group);
  }

  for (const match of Array.from(text.matchAll(BARE))) {
    const end = match.index! + match[0].length;
    const start = end - match[1]!.length - match[2]!.length;
    if (OTHER_LAW.test(text.slice(end)) || found.some(item => start < item.end && end > item.start)) continue;
    found.push({ start, end, target: toTarget(false, match[1]!, match[2]!) });
  }

  return found.sort((a, b) => a.start - b.start);
}

/** The first article a mention opens. A chapter opens at its first article. */
export function referenceArticle(target: ReferenceTarget): number {
  return target.kind === 'article'
    ? target.articleNumber
    : CONSTITUTION_META.find(chapter => chapter.number === target.chapterNumber)!.articleRange[0];
}
