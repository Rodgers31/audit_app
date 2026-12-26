'use client';

import { useState } from 'react';
import {
  Bar, BillsBesideBudget, Blocks, Box, Building, Button, ButtonLink, Choices, CorrectedFigure, DashedNote, DidNotLoad, Field,
  FindingCard, FindingYears, FindingsList, Gaps, GradeLetter, Key, LevelTag, LinkButton, Loading, LoadingFigure, NoteStacks,
  NothingFound, NotPublished, OpenFinding, Page, PageHeader, PageTabs, PaperPile, PartYear, Picker, SearchField, SmallNotes, SourceLine,
  Sources, Stamp, TapedNote, Tag, TextLink, TillSlip, TornNote, TornStrip, VERDICTS, VerdictFile, VerdictGuide, VerdictStamp, VerdictTag,
  type Letter,
} from '@/components/kit';
import CountyMap, { type MapCounty, type MapTone } from '@/components/kit/CountyMap';
import { COUNTY_SHAPES } from '@/components/kit/countyShapes';
import { REGION_COUNTIES, type CountyRegion } from '@/lib/counties/regions';
import { MAP_SAMPLE } from './mapSample';
import { COUNTY_SAMPLE, MINISTRY_SAMPLE } from './samples';

const TABS = [
  { href: '/kit-preview', label: 'Overview' }, { href: '/kit-preview#money', label: 'Money' },
  { href: '/kit-preview#auditor', label: 'What the auditor found', short: 'Auditor' }, { href: '/kit-preview#scores', label: 'Scores' },
];
const LETTERS: [Letter, string][] = [['A', '85 and above'], ['B', '70 to 84'], ['C', '55 to 69'], ['D', '40 to 54'], ['F', 'Below 40']];
const COLORS = [
  ['Green', '--kit-green', 'Money that is fine, or a clean report'], ['Amber', '--kit-amber', 'A warning, or just below the mark'],
  ['Red', '--kit-red', 'Serious, or far off the mark'], ['Teal', '--kit-teal', 'Money owed at home'], ['Gold', '--kit-gold', 'Money owed abroad'],
  ['Grey', '--kit-grey', 'A note, or no figure'], ['Black', '--kit-black', 'Text, and “could not be judged”'],
];
const COB = { publisher: 'Controller of Budget', page: 43, detail: '2025/26', href: 'https://cob.go.ke/' };
const YEARS = [
  { year: '2020/21', serious: 0, warning: 38, note: 4 }, { year: '2021/22', serious: 11, warning: 19, note: 2 },
  { year: '2022/23', serious: 7, warning: 27, note: 6 }, { year: '2023/24', serious: 0, warning: 42, note: 4 },
  { year: '2024/25', serious: 10, warning: 29, note: 4 },
];
const grid = (least: number) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${least}px), 1fr))`, gap: 24 });
const noop = () => undefined;

type Step = { tone: MapTone; label: string };
const QUESTIONS: Record<string, { label: string; steps: Step[]; step: (row: typeof MAP_SAMPLE[number]) => number }> = {
  verdict: { label: 'Auditor’s verdict', step: row => ['wrong', 'parts', 'clean'].indexOf(row[1]), steps: [{ tone: 'red', label: 'Accounts are wrong' }, { tone: 'amberPale', label: 'Problems in parts' }, { tone: 'clean', label: 'Clean report' }] },
  spent: { label: 'Budget spent', step: ([, , spent]) => spent < 65 ? 0 : spent < 70 ? 1 : spent < 80 ? 2 : 3, steps: [{ tone: 'red', label: 'Below 65' }, { tone: 'amber', label: '65 to 69' }, { tone: 'greenPale', label: '70 to 79' }, { tone: 'greenMid', label: '80 or more' }] },
  bills: { label: 'Unpaid bills', step: ([, , , bills]) => bills === null ? 4 : bills > 25 ? 0 : bills >= 10 ? 1 : bills >= 5 ? 2 : 3, steps: [{ tone: 'red', label: 'Above 25%' }, { tone: 'amber', label: '10 to 25%' }, { tone: 'amberPale', label: '5 to 10%' }, { tone: 'sand', label: 'Under 5%' }, { tone: 'none', label: 'Not reported' }] },
  person: { label: 'Budget per person', step: ([, , , , person]) => person < 12000 ? 0 : person < 16000 ? 1 : person < 20000 ? 2 : 3, steps: [{ tone: 'green1', label: 'Under 12,000' }, { tone: 'green2', label: '12,000 to 15,999' }, { tone: 'green3', label: '16,000 to 19,999' }, { tone: 'green4', label: '20,000 or more' }] },
};

function MapSample() {
  const [question, setQuestion] = useState('verdict');
  const [region, setRegion] = useState('all');
  const [chosen, setChosen] = useState('west-pokot');
  const { label, steps, step } = QUESTIONS[question];
  const counties: MapCounty[] = MAP_SAMPLE.map(row => ({ id: row[0], tone: steps[step(row)].tone, says: `${steps[step(row)].label}.` }));
  const legend = steps.map((item, i) => ({ ...item, value: String(MAP_SAMPLE.filter(row => step(row) === i).length) }));
  const map = { label: `${label}, by county`, counties, legend, chosen, onChoose: setChosen, region: region === 'all' ? null : region as CountyRegion };
  return (
    <Box title='The map of counties' line='Home draws it 520 wide and Counties 405.'>
      <div style={grid(260)}>
        <Choices label='Question' value={question} onChange={setQuestion} options={Object.entries(QUESTIONS).map(([value, item]) => ({ value, label: item.label }))} />
        <Picker label='Region' value={region} onChange={setRegion} options={[{ value: 'all', label: 'All of Kenya' }, ...Object.keys(REGION_COUNTIES).map(value => ({ value, label: value }))]} />
      </div>
      <p>Chosen: <b>{COUNTY_SHAPES.find(county => county.id === chosen)?.name}</b></p>
      <div style={grid(480)}><CountyMap {...map} /><CountyMap {...map} chosen={null} maxWidth={405} /></div>
    </Box>
  );
}

export default function Preview() {
  const [choice, setChoice] = useState('all');
  const [year, setYear] = useState('2024/25');
  const [words, setWords] = useState('fule');
  const [office, setOffice] = useState('all');
  const county = office === 'all' ? COUNTY_SAMPLE : COUNTY_SAMPLE.filter(finding => finding.office.startsWith(office));
  return (
    <Page tabs={<PageTabs label='Sample' items={TABS} current='/kit-preview' />} header={
      <PageHeader title='Shared parts' line='Every part in every state. For testing only.' crumbs={[{ label: 'Counties', href: '/counties' }, { label: 'Nairobi', href: '/counties/nairobi-city-county' }]}
        actions={<><Button>Follow</Button><ButtonLink href='/counties/compare'>Compare</ButtonLink><Button>Share</Button><Button>Save as PDF</Button></>} />
    }>
      <Box title='One small family of pictures, each with one meaning' line='The same picture always means the same thing, on every page.' foot='Every picture also has its number written on it or beside it, so nobody has to count.'>
        <div style={grid(250)}>
          <TornNote label='74 of every 100 shillings spent' pieces={[{ share: 74, text: '74', tone: 'green' }, { share: 26, tone: 'left' }]} wide={{ width: 262, height: 96 }} />
          <TillSlip title='2025/26' lines={[{ label: 'Raised', value: '100' }, { label: 'Debt', value: '−72', wrong: true }]} total={{ label: 'LEFT', value: '28' }} />
          <VerdictFile above='County Executive of' name='Nairobi City' year='2024/25' verdict='parts' size='small' />
          <PaperPile billions={28} label='28 billion shillings of unpaid bills' />
          <Building percent={64} label='64 of every 100 shillings for building were used' />
          <TapedNote label='77 raised, 23 borrowed' pieces={[{ share: 77, text: '77', tone: 'green' }, { share: 23, text: '23', tone: 'red' }]} wide={{ width: 256, height: 100 }} />
          <DashedNote amount='KES 107.9M' note='medicine, Garissa' />
          <Blocks label='Who Kenya owes' groups={[{ name: 'At home', text: '6.95T', tone: 'teal', items: [{ name: 'Banks', value: 3, text: '3.0T' }, { name: 'Pension funds', value: 2, text: '2.0T' }, { name: 'Others', value: 1.95, text: '1.95T' }] }, { name: 'Abroad', text: '5.5T', tone: 'gold', items: [{ name: 'World Bank', value: 3, text: '3.0T' }, { name: 'Others', value: 2.5, text: '2.5T' }] }]} />
        </div>
      </Box>
      <Box title='Wide pictures'>
        <TornNote rosettes label='Where 100 shillings went' pieces={[{ share: 48, text: '48', lines: ['salaries and', 'running costs'], tone: 'green' }, { share: 30, text: '30', lines: ['debt'], tone: 'red' }, { share: 14, text: '14', tone: 'greenMid' }, { share: 8, text: '8', tone: 'greenPale' }]} wide={{ width: 1150, height: 130 }} big={52} />
        <TapedNote label='Where 100 shillings came from, 10 never came' pieces={[{ share: 60, text: '60', tone: 'green' }, { share: 20, text: '20', tone: 'greenMid' }, { share: 10, text: '10', tone: 'gold' }]} gap={{ share: 10, text: '10' }} wide={{ width: 1150, height: 120 }} />
        <TornStrip percent={74} text='33.10B spent' restText='11.5B not spent' tone='green' label='74 of every 100 shillings spent' />
        <TornStrip percent={8} text='8 of every 100' tone='red' label='8 of every 100 shillings spent' />
        <TornStrip percent={104} text='4 over the budget' tone='red' label='104 spent for every 100 planned' />
        <TornStrip percent={0} text='Nothing spent' tone='green' label='Nothing spent' />
        <NoteStacks label='What Kenya owes, 2014 to 2026' each={500e9} data={Array.from({ length: 13 }, (_, i) => ({ year: String(2014 + i), value: (2.4 + i * 0.93) * 1e12, text: `${(2.4 + i * 0.93).toFixed(1)}T`, strong: i === 12 }))} />
        <div style={grid(330)}>
          <BillsBesideBudget label='Nairobi owes 86.77 billion and expected 44.6 billion for the year' bills={{ text: 'KES 86.8B', caption: 'unpaid bills', billions: 86.8, ages: [{ label: 'over three years old', billions: 60, text: '60.0B', age: 3 }, { label: 'one to three years', billions: 16, text: '16.0B', age: 1 }, { label: 'no date given', billions: 10.8, text: '10.8B', age: null }] }} budget={{ text: 'KES 44.6B', caption: 'a year’s budget', billions: 44.6 }} />
          <div><SmallNotes value={44.6} each={1} unspent={11.5} label='44.6 billion planned, 11.5 billion not spent' /><DashedNote amount='KES 21.0M' note='Garissa' share={0.2} align='start' /><DashedNote amount='KES 107.9M' note='Nairobi' share={1} align='start' /></div>
        </div>
      </Box>
      <MapSample />
      <Box title='One meaning for each color'><div style={grid(130)}>{COLORS.map(([name, token, means]) => <div key={name}><div style={{ height: 62, borderRadius: 4, background: `var(${token})` }} /><b>{name}</b><p>{means}</p></div>)}</div></Box>
      <Box title='One set of letters, for money and for audits'><div style={grid(150)}>{LETTERS.map(([letter, range]) => <div key={letter} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><GradeLetter letter={letter} /><b>{range}</b></div>)}</div></Box>
      <Box title='The same parts on every page' meta='2024/25' side={<><VerdictStamp verdict='clean' /><VerdictStamp verdict='parts' size='normal' /><VerdictStamp verdict='wrong' size='large' /><Stamp text={'Could not\nbe judged'} tone='black' /></>}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}><Button kind='main'>Main action</Button><Button>Other action</Button><Button kind='main' disabled>Wait</Button><TextLink href='/sources'>A link</TextLink><LinkButton>A link that acts here</LinkButton></div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><LevelTag level='serious' /><LevelTag level='warning' /><LevelTag level='note' />{VERDICTS.map(verdict => <VerdictTag key={verdict} verdict={verdict} />)}{VERDICTS.map(verdict => <VerdictTag key={verdict} verdict={verdict} strong />)}</div>
        <Bar percent={62} tone='amber' mark={35} label='62 of every 100, the limit is 35' /><Bar percent={8} tone='red' label='8 of every 100' />
        <Key items={[{ label: 'Spent', tone: 'green', value: '33.10B' }, { label: 'Not spent', dashed: true, value: '11.5B' }]} />
        <Sources items={[COB, { publisher: 'Auditor-General', page: '685 to 687' }]} />
        <Choices label='Sort' value={choice} onChange={setChoice} options={[{ value: 'all', label: 'Can’t be explained' }, { value: 'bills', label: 'Unpaid bills' }, { value: 'spent', label: 'Spent' }]} />
        <div style={grid(220)}><Picker label='Year' value={year} onChange={setYear} options={YEARS.map(item => ({ value: item.year, label: item.year }))} /><SearchField label='Find a county' value='' onChange={noop} /><Field label='Email' type='email' placeholder='you@example.com' hint='No password needed.' /><Field label='Email' type='email' defaultValue='you@' error='Check the address.' /></div>
        <VerdictGuide current='wrong' />
        <FindingYears years={YEARS} current={year} onPick={setYear} />
      </Box>
      <div style={{ ...grid(360), alignItems: 'start' }}>
        <Loading title='Loading' label='Loading Nairobi’s figures' />
        <DidNotLoad title='It did not load' onRetry={noop} source={COB} />
        <NotPublished title='Not published' reason='The report leaves it blank. We will add it if Nandi reports it.' source={COB} />
        <NothingFound words={words} onChange={setWords} onClear={() => setWords('')} searchLabel='Search' suggestion={{ words: 'fuel', count: 142, onPick: () => setWords('fuel') }} />
        <PartYear title='Part of a year' percent={63} text='63 of every 100 spent' tone='green' label='63 of every 100 shillings spent in nine months' explain='July 2025 to March 2026. The full year is not published yet.' period='Nine months only' />
        <CorrectedFigure title='A corrected figure' explain='We said KES 4.82T. The right figure is KES 5.49T.' date='22 December 2026' />
      </div>
      <p>A figure inside a sentence: <LoadingFigure label='Loading the total' /> so far. <Tag>Nine months only</Tag> <Tag filled>Corrected</Tag> <SourceLine publisher='No address, so no link' /></p>
      <FindingsList id='auditor' findings={county} title={`${county.length} findings in the newest audit`} search
        years={{ value: year, onChange: setYear, options: YEARS.map(item => ({ value: item.year, label: item.year === '2024/25' ? '2024/25, newest' : item.year })) }}
        offices={{ value: office, onChange: setOffice, options: [{ value: 'all', label: 'Whole county' }, { value: 'County Executive', label: 'County Executive' }, { value: 'County Assembly', label: 'County Assembly' }] }}
        foot='The labels follow the auditor’s report, not the amount. A warning can be about more money than a serious finding. No finding is proof that money was lost.' />
      <FindingsList findings={MINISTRY_SAMPLE} group='none' title='What the auditor found in schools' meta='State Department for Basic Education, 2024/25' />
      <FindingsList findings={[]} group='none' title='A list with nothing in it' empty='The auditor’s report for this year is not published yet.' />
      <div style={grid(300)}>{COUNTY_SAMPLE.slice(0, 2).map(finding => <FindingCard key={finding.key} finding={finding} showYear />)}</div>
      <Box title='One finding on its own'><OpenFinding finding={{ ...COUNTY_SAMPLE[1], report: { ...COUNTY_SAMPLE[1].report, url: null } }} noReport='The report is no longer at its address.' /></Box>
      <Gaps items={[{ what: 'Spending by ward', why: 'Counties don’t report it to the Controller of Budget.' }, { what: 'Contracts', why: 'No public list covers all 47 counties.' }]} />
    </Page>
  );
}
