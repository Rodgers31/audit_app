/** Laying an article out by its clauses never loses a word of the law. */
import { clauseLines, findClauseLine } from '@/components/learn/constitution/clauses';
import { CONSTITUTION_META } from '@/data/constitution';
import type { ConstitutionChapter } from '@/data/constitution/types';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const articles = CONSTITUTION_META.flatMap(({ dataPath }) =>
  (JSON.parse(readFileSync(join(process.cwd(), 'public', dataPath), 'utf8')) as ConstitutionChapter).articles);
const letters = (text: string) => text.replace(/\s+/g, '');
const paragraphs = (number: number) => articles.find(article => article.number === number)!.paragraphs;

test('all 264 articles keep every word', () => {
  expect(articles).toHaveLength(264);
  for (const { paragraphs: text } of articles) for (const paragraph of text) {
    expect(letters(clauseLines(paragraph).map(line => line.text).join(''))).toBe(letters(paragraph));
  }
});

test('the clause a mention names is found', () => {
  const named = (number: number, clauses: string[]) => {
    const found = findClauseLine(paragraphs(number), clauses);
    return found && clauseLines(paragraphs(number)[found.paragraph]!)[found.line]!.text;
  };
  expect(named(97, ['1', 'c'])).toMatch(/^\(c\) twelve members/);
  expect(named(229, ['8'])).toMatch(/^\(8\) Within three months/);
  expect(named(97, ['9'])).toBeFalsy();
});
