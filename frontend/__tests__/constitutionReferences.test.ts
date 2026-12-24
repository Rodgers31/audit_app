/** Every mention of another article or chapter opens it. Checked on the text itself. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSTITUTION_META } from '@/data/constitution';
import type { ConstitutionChapter } from '@/data/constitution/types';
import { findReferences, referenceArticle } from '@/components/learn/constitution/references';

const articles = CONSTITUTION_META.flatMap(({ dataPath }) =>
  (JSON.parse(readFileSync(join(process.cwd(), 'public', dataPath), 'utf8')) as ConstitutionChapter).articles);
const byNumber = new Map(articles.map(article => [article.number, article]));
const passages = articles.flatMap(article =>
  [...article.paragraphs, article.summary ?? '', article.explanation ?? ''].map(text => ({ number: article.number, text })));

const mentions = (text: string) => findReferences(text).map(({ start, end, target }) => [
  text.slice(start, end),
  target && (target.kind === 'chapter' ? `chapter ${target.chapterNumber}` : [target.articleNumber, ...target.clauses].join('.')),
]);

test.each<[string, (string | null)[][]]>([
  ['as provided in Article 97.', [['Article 97', '97']]],
  ['under Articles 95 and 96', [['Articles 95', '95'], ['96', '96']]],
  ['Articles 109 to 113.', [['Articles 109', '109'], ['113', '113']]],
  ['Article 76, 77 or 78(2)— (a)', [['Article 76', '76'], ['77', '77'], ['78(2)', '78.2']]],
  ['Article 182 (3)(b).', [['Article 182 (3)(b)', '182.3.b']]],
  ['Articles 97(1)(c) and 98(1)(b), (c) and (d), and under 177(1)(b) and (c)',
    [['Articles 97(1)(c)', '97.1.c'], ['98(1)(b)', '98.1.b'], ['177(1)(b)', '177.1.b']]],
  ['a contravention of Chapter Six;', [['Chapter Six', 'chapter 6']]],
  ['the commissions in Chapter 15, Parliament', [['Chapter 15', 'chapter 15']]],
  ['Part 4 of Chapter Twelve', [['Chapter Twelve', 'chapter 12']]],
])('%s', (text, expected) => expect(mentions(text)).toEqual(expected));

test.each([
  'under this Article', 'subject to clause (2)', 'this Chapter', 'Part 4 of this Chapter',
  'the Fourth Schedule', 'Article 2 of the Universal Declaration', 'under section 12 of the Public Audit Act',
  'at least 12 members, or 20 days',
])('no link: %s', text => expect(findReferences(text)).toEqual([]));

test('an article that does not exist is never a link', () => {
  expect(mentions('Article 265 and Chapter 19')).toEqual([['Article 265', null], ['Chapter 19', null]]);
});

test('no number in the official text is left out', () => {
  // Every whole number outside brackets is a mention, apart from dates and Parts.
  const missed = articles.flatMap(({ number, paragraphs }) => paragraphs.flatMap(text => {
    const refs = findReferences(text);
    return Array.from(text.matchAll(/\d+(?:st|th)?|\bChapter [A-Z]\w+/g))
      .filter(({ 0: word, index }) => text[index! - 1] !== '('
        && !refs.some(ref => ref.target && ref.start <= index! && index! + word.length <= ref.end))
      .map(({ index }) => `${number}: ${text.slice(Math.max(0, index! - 5), index! + 22)}`);
  }));
  expect(missed).toEqual([
    '9: d on 1st June; (b) Mashujaa',
    '9: d on 20th October; and (c) ',
    '9: d on 12th December.',
    '95: Part 4 of this Chapter.',
    '95: Part 4 of Chapter Twelve; (',
    '260: Part 3 of Chapter Seven; “p',
  ]);
});

test('every mention opens an article that has the clause it names', () => {
  let count = 0;
  for (const { number, text } of passages) {
    for (const { start, end, target } of findReferences(text)) {
      count += 1;
      expect({ number, mention: text.slice(start, end), found: target !== null }).toMatchObject({ found: true });
      const article = byNumber.get(referenceArticle(target!))!;
      const clause = target!.kind === 'article' ? target!.clauses[0] : undefined;
      if (!clause) continue;
      const paragraph = article.paragraphs.find(item => item.startsWith(`(${clause})`));
      expect({ number, mention: text.slice(start, end), clause: Boolean(paragraph) }).toMatchObject({ clause: true });
      for (const part of (target as { clauses: string[] }).clauses.slice(1)) {
        expect({ number, mention: text.slice(start, end), part, has: paragraph!.includes(`(${part})`) }).toMatchObject({ has: true });
      }
    }
  }
  expect(count).toBeGreaterThan(200);
});
