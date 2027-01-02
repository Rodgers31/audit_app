import { useDeferredValue, useState } from 'react';
import { FilterChips } from '@/components/admin/kit';
import { Button } from '@/components/kit';
import type { MediaAsset } from '@/lib/api/socialMedia';
import { useMediaLibrary } from '@/lib/hooks/useSocialMedia';
import OwnPicture from './OwnPicture';
import styles from './pictures.module.css';

const KINDS = [{ value: '', label: 'All' }, { value: 'image', label: 'Pictures' }, { value: 'video', label: 'Videos' }] as const;
type Kind = (typeof KINDS)[number]['value'];

/** Finds one among many by what it shows. */
export function FindPicture({ q, onQ, kind, onKind }: { q: string; onQ: (q: string) => void; kind: Kind; onKind: (kind: Kind) => void }) {
  return (
    <div className={styles.search}>
      <input type='search' value={q} placeholder='Search what they show' aria-label='Search your pictures' maxLength={100} onChange={event => onQ(event.target.value)} />
      <FilterChips label='Kind' items={KINDS} value={kind} onChange={onKind} />
    </div>
  );
}

/** The pictures already added, newest first, to tap one. */
export default function SavedPictures({ chosen, onPick }: { chosen: readonly string[]; onPick: (asset: MediaAsset) => void }) {
  const [page, setPage] = useState(1), [q, setQ] = useState(''), [kind, setKind] = useState<Kind>('');
  const { data, error, isFetching } = useMediaLibrary(page, useDeferredValue(q), kind, true);
  const searching = !!q || !!kind;
  if (error) return <p role='alert'>We can’t reach the server, so we can’t show the pictures you have added.</p>;
  if (!data && !searching) return <p role='status'>Loading your pictures…</p>;
  if (data && !data.total && !searching) return <p className={styles.note}>You haven’t added any yet.</p>;
  return (
    <div>
      {(searching || data!.total > 6) && <FindPicture q={q} onQ={next => { setQ(next); setPage(1); }} kind={kind} onKind={next => { setKind(next); setPage(1); }} />}
      {data && !data.assets.length && <p>Nothing matches that.</p>}
      <ul className={styles.options} aria-label='Your pictures'>
        {data?.assets.map(asset => (
          <li key={asset.id}>
            <button type='button' aria-pressed={chosen.includes(asset.id)} onClick={() => onPick(asset)}>
              <OwnPicture id={asset.id} words={asset.default_alt_text} wide hidden />{asset.default_alt_text || asset.filename}
            </button>
          </li>
        ))}
      </ul>
      {data && (page > 1 || data.has_more) && (
        <div className={styles.more}>
          <Button disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button disabled={!data.has_more || isFetching} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      )}
    </div>
  );
}
