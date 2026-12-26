import { fireEvent, render, screen } from '@testing-library/react';
import { FindingYears } from '@/components/kit';

const YEARS = [{ year: '2020/21', serious: 0, warning: 38, note: 4 }, { year: '2021/22', serious: 11, warning: 19, note: 2 }];

it('says every number it shows, in the order it shows them: the total, each level, then the year', () => {
  const onPick = jest.fn();
  render(<FindingYears years={YEARS} current='2021/22' onPick={onPick} />);
  const [first, second] = screen.getAllByRole('button');
  // Tests don't load the style sheet, so the phone's short year is there too.
  expect(first).toHaveAccessibleName(/^42 in all: 0 serious, 38 warnings, 4 notes\.\s*2020\/21/);
  expect(second).toHaveAccessibleName(/^32 in all: 11 serious, 19 warnings, 2 notes\.\s*2021\/22/);
  expect(second).toHaveAttribute('aria-pressed', 'true');
  // A label of its own could say something else than what is on the page.
  expect(first).not.toHaveAttribute('aria-label');
  fireEvent.click(first);
  expect(onPick).toHaveBeenCalledWith('2020/21');
});

it('says the same when the years are only a picture', () => {
  const { container } = render(<FindingYears years={YEARS} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(container.firstElementChild!.children[0].textContent).toMatch(/^42 in all: 0 serious, 38 warnings, 4 notes\.\s*2020\/21/);
  expect(container.querySelector('[role=img], [aria-label]')).toBeNull();
});
