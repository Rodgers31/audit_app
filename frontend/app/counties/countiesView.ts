import { countyIdOf, isQuestion, type Question } from '@/lib/counties/figures';
import { REGION_COUNTIES, type CountyRegion } from '@/lib/counties/regions';

/** What the reader is looking at. It is all in the address, so a shared link opens the same thing. */
export interface CountiesView { question: Question; region: CountyRegion | null; county: string | null }

type Asked = { get(name: string): string | null };

export function viewFrom(asked: Asked): CountiesView {
  const question = asked.get('question');
  const region = asked.get('region');
  const county = asked.get('county');
  return {
    question: isQuestion(question) ? question : 'verdict',
    region: region && Object.hasOwn(REGION_COUNTIES, region) ? region as CountyRegion : null,
    county: county ? countyIdOf(county) : null,
  };
}

/** The address for a view. Anything else in it, such as where the reader came from, stays. */
export function withView(search: string, view: CountiesView): string {
  const query = new URLSearchParams(search);
  const put = (name: string, value: string | null) => { if (value) query.set(name, value); else query.delete(name); };
  put('question', view.question === 'verdict' ? null : view.question);
  put('region', view.region);
  put('county', view.county);
  const text = query.toString();
  return text ? `?${text}` : '';
}
