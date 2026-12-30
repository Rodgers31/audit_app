import { CONSTITUTION_META } from '@/data/constitution';
import { followHere } from './followHere';
import styles from './book.module.css';

/** The articles of one chapter, each a link that opens it. */
export default function ArticleRows({ chapter, current, onPick }: { chapter: number; current?: number; onPick: (article: number) => void }) {
  const meta = CONSTITUTION_META.find(item => item.number === chapter);
  return (
    <ul className={styles.rows} lang='en'>
      {meta?.articleTitles.map(({ number, title }) => (
        <li key={number}>
          <a href={`/learn?article=${number}#constitution-book`} aria-current={number === current ? 'page' : undefined}
            onClick={followHere(() => onPick(number))}><b>{number}</b><span>{title}</span></a>
        </li>
      ))}
    </ul>
  );
}
