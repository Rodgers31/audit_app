/** The Constitution we publish is the official PDF's text, article by article. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSTITUTION_META } from '@/data/constitution';
import type { ConstitutionArticle, ConstitutionChapter } from '@/data/constitution/types';
import official from './fixtures/constitution-official.json';

// Same rules as scripts/check-constitution-text.py: spacing and glyph shape only.
const fold = (text: string) => text
  .replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
  .replace(/[–—-]{2,}|—/g, '—').replace(/–/g, '-')
  .replace(/\s+/g, '');

const chapters = CONSTITUTION_META.map(({ dataPath }) =>
  JSON.parse(readFileSync(join(process.cwd(), 'public', dataPath), 'utf8')) as ConstitutionChapter);
const articles = chapters.flatMap(chapter => chapter.articles);
const reference = official.articles as unknown as Record<string, [number, string, string]>;

const text = (article: ConstitutionArticle) => article.paragraphs.join(' ');

test('all 264 articles are there, once each and in order', () => {
  expect(articles.map(article => article.number)).toEqual(Array.from({ length: 264 }, (_, index) => index + 1));
  expect(Object.keys(reference)).toHaveLength(264);
});

test('every article has the official text', () => {
  const different = articles.filter(article =>
    createHash('sha256').update(fold(text(article))).digest('hex').slice(0, 16) !== reference[article.number]![2]);
  expect(different.map(article => article.number)).toEqual([]);
});

test('every article has the official title and first page', () => {
  const ours = articles.map(article => [article.number, article.summarySourcePage, fold(article.title)]);
  expect(ours).toEqual(articles.map(({ number }) => [number, reference[number]![0], fold(reference[number]![1])]));
});

test('the contents list shows the same titles as the articles', () => {
  expect(CONSTITUTION_META.flatMap(chapter => chapter.articleTitles))
    .toEqual(articles.map(({ number, title }) => ({ number, title })));
});

test('Article 9 names the three national days', () => {
  const days = articles[8]!.paragraphs[2]!;
  expect(days).toContain('(a) Madaraka Day, to be observed on 1st June');
  expect(days).toContain('(b) Mashujaa Day, to be observed on 20th October');
  expect(days).toContain('(c) Jamhuri Day, to be observed on 12th December');
});

test('every article has plain words', () => {
  expect(articles.filter(article => !article.summary?.trim()).map(article => article.number)).toEqual([]);
});

test('the plain words for Article 14 keep the date in clause (5)', () => {
  expect(articles[13]!.paragraphs[4]).toContain('who, on the effective date, has ceased to be a Kenyan citizen');
  expect(articles[13]!.summary).toContain('by the date the Constitution took effect, because they took another country');
});

test('the search-by-meaning index lists the same articles and titles', () => {
  const index = JSON.parse(readFileSync(join(process.cwd(), 'public/data/constitution/embeddings-index.json'), 'utf8'));
  expect(index.articles.map(({ art, title }: { art: number; title: string }) => ({ number: art, title })))
    .toEqual(articles.map(({ number, title }) => ({ number, title })));
});
