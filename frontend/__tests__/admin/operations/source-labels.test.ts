import {sourceLabel,sourceLabels} from '@/lib/admin/sourceLabels';

test.each(['__proto__','constructor','toString','hasOwnProperty','valueOf'])('unregistered source %s always has a text label',domain=>{
  expect(typeof sourceLabel(domain)).toBe('string');
  expect(sourceLabel(domain)).toContain(domain.replaceAll('_',' '));
});
test('every source has its plain name, and the run page keeps the names of its sites',()=>{
  expect(Object.fromEntries(Object.keys(sourceLabels).map(key=>[key,sourceLabel(key)]))).toMatchObject({
    pending_bills:'Unpaid bills',audits:'Auditor-General’s findings',revenue_by_source:'Taxes by type',learning_hub:'Learn pages',
    county_borrowing:'County borrowing',cra:'Sharing of revenue',opendata:'Economic Survey',oag:'Auditor-General'});
  expect(Object.keys(sourceLabels)).toHaveLength(15+3+5);
  for(const name of Object.values(sourceLabels)) expect(name).not.toMatch(/\b(job|domain|ingestion|worker|payload|KRA)\b/i);
});
