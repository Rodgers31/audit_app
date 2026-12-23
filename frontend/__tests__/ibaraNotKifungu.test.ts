import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { learnHome } from '@/lib/i18n/messages/learnHome';

/** An article of the Constitution is "ibara" in Kiswahili. "Kifungu" is a section of an ordinary law. */
const ROOT = join(__dirname, '..');
const SECTION_OF_A_LAW = 'Sheria ya Usimamizi wa Fedha za Umma, kifungu cha 107(2)(b)';

const files = ['app', 'components', 'data', 'lib'].flatMap(folder =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter(name => /\.tsx?$/.test(name)).map(name => join(folder, name)));

test('no Kiswahili line calls an article of the Constitution "kifungu"', () => {
  const found = files.flatMap(file => readFileSync(join(ROOT, file), 'utf8').replace(SECTION_OF_A_LAW, '').split('\n')
    .flatMap((line, at) => (/\b[kv]ifungu\b/i.test(line) ? [`${file}:${at + 1} ${line.trim()}`] : [])));
  expect(files).toContain(join('lib', 'i18n', 'messages', 'learnHome.ts'));
  expect(found).toEqual([]);
});

test.each([
  ['saved', 'Imehifadhiwa'],
  ['kiswahili', 'Isome kwa Kiswahili (PDF)'],
  ['pickOne', 'Chagua moja uifungue.'],
] as const)('"%s" agrees with ibara without naming it', (word, sw) => {
  expect(learnHome('sw', word)).toBe(sw);
});
