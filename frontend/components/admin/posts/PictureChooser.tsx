'use client';

import { useState } from 'react';
import { Dialog } from '@/components/admin/kit';
import PostPicture from '@/components/admin/kit/PostPicture';
import type { PostFigure, PictureStyle } from '@/components/admin/kit/types';
import AddPicture from '@/components/admin/pictures/AddPicture';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import styles from '@/components/admin/pictures/pictures.module.css';
import { Button } from '@/components/kit';
import { inStyle, PICTURE_STYLES, stylesFor } from '@/lib/admin/pictureStyles';
import { useMediaLibrary } from '@/lib/hooks/useSocialMedia';

/** What the post carries: one of the ready styles, or a picture of the owner's own. */
export type PictureChoice = { style: PictureStyle } | { assetId: string };

const styleName = (style: PictureStyle) => PICTURE_STYLES.find(item => item.style === style)!.name;

/** The pictures already added, newest first, to tap one. */
function Saved({ chosen, onPick }: { chosen: string | null; onPick: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const { data, error, isFetching } = useMediaLibrary(page, '', '', true);
  if (error) return <p role='alert'>We can’t reach the server, so we can’t show the pictures you have added.</p>;
  if (!data) return <p role='status'>Loading your pictures…</p>;
  if (!data.total) return null;
  return (
    <div>
      <ul className={styles.options} aria-label='Your pictures'>
        {data.assets.map(asset => (
          <li key={asset.id}>
            <button type='button' aria-pressed={asset.id === chosen} onClick={() => onPick(asset.id)}>
              <OwnPicture id={asset.id} words={asset.default_alt_text} wide hidden />{asset.default_alt_text || asset.filename}
            </button>
          </li>
        ))}
      </ul>
      {(page > 1 || data.has_more) && (
        <div className={styles.more}>
          <Button disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button disabled={!data.has_more || isFetching} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      )}
    </div>
  );
}

/**
 * The picture for a post: a small one, one line about it, "Another style" and
 * "Use my own". It offers only the styles the figure has the numbers for. The
 * picture is drawn from the figure, so changing the figure changes it too.
 */
export default function PictureChooser({ figure, value, onChange }: {
  figure: PostFigure;
  /** Empty until something other than the figure's own style is chosen */
  value: PictureChoice | null;
  onChange: (choice: PictureChoice) => void;
}) {
  const [open, setOpen] = useState<'styles' | 'own' | null>(null);
  const own = value && 'assetId' in value ? value.assetId : null;
  const styleNow = value && 'style' in value ? inStyle(figure, value.style).picture.style : figure.picture.style;
  const offered = stylesFor(figure), other = offered.length > 1 || !!own;
  const pick = (choice: PictureChoice) => { setOpen(null); onChange(choice); };
  return (
    <div className={styles.choice}>
      {own ? <OwnPicture key={own} id={own} words='The picture you added for this post' wide /> : <PostPicture figure={inStyle(figure, styleNow)} size={130} />}
      <div className={styles.choiceWords}>
        <p className={styles.note}>{own ? 'Your own picture. It stays the same if you change the figure.' : 'Made from the figure. Change the figure and the picture changes too.'}</p>
        <div className={styles.buttons}>
          <Button disabled={!other} onClick={() => setOpen('styles')}>{own ? 'Use the figure’s picture' : 'Another style'}</Button>
          <Button onClick={() => setOpen('own')}>Use my own</Button>
        </div>
        {!other && <p className={styles.note}>This figure only fits the {styleName(styleNow).toLowerCase()}.</p>}
      </div>
      <Dialog open={open === 'styles'} title={own ? 'Use the figure’s picture' : 'Another style'} onClose={() => setOpen(null)} actions={<Button onClick={() => setOpen(null)}>{own ? 'Keep my own' : 'Keep this one'}</Button>}>
        <ul className={styles.options}>
          {offered.map(style => (
            <li key={style}>
              <button type='button' aria-pressed={!own && style === styleNow} onClick={() => pick({ style })}><PostPicture figure={inStyle(figure, style)} />{styleName(style)}</button>
            </li>
          ))}
        </ul>
      </Dialog>
      <Dialog open={open === 'own'} title='Use my own' onClose={() => setOpen(null)} actions={<Button onClick={() => setOpen(null)}>Keep this one</Button>}>
        <div className={styles.own}><Saved chosen={own} onPick={assetId => pick({ assetId })} /><AddPicture onAdded={asset => pick({ assetId: asset.id })} /></div>
      </Dialog>
    </div>
  );
}
