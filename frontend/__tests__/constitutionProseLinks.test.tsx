import '@testing-library/jest-dom';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { renderProse } from '@/components/learn/constitution/prose';

test('a mention is a real link that a plain click opens inside the reader', () => {
  const open = jest.fn();
  render(<p>{renderProse('in contravention of Chapter Six or Article 97(1)(c)', { onRefClick: open })}</p>);

  const chapter = screen.getByRole('link', { name: 'Chapter Six' });
  const article = screen.getByRole('link', { name: 'Article 97(1)(c)' });
  expect(chapter).toHaveAttribute('href', '/learn?article=73#constitution-book');
  expect(article).toHaveAttribute('href', '/learn?article=97#constitution-book');

  fireEvent.click(article);
  expect(open).toHaveBeenCalledWith({ kind: 'article', articleNumber: 97, chapterNumber: 8, clauses: ['1', 'c'] });
});

test('a click that asks for a new tab is left to the browser', () => {
  const open = jest.fn();
  render(<p>{renderProse('under Article 97', { onRefClick: open })}</p>);
  const link = screen.getByRole('link', { name: 'Article 97' });
  link.removeAttribute('href'); // jsdom cannot navigate
  const click = createEvent.click(link, { metaKey: true });
  fireEvent(link, click);
  expect(open).not.toHaveBeenCalled();
  expect(click.defaultPrevented).toBe(false);
});
