'use client';

import { useState } from 'react';
import { Dialog } from '@/components/admin/kit';
import PostPicture from '@/components/admin/kit/PostPicture';
import type { PostFigure, PictureStyle } from '@/components/admin/kit/types';
import AddPicture from '@/components/admin/pictures/AddPicture';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import SavedPictures from '@/components/admin/pictures/SavedPictures';
import styles from '@/components/admin/pictures/pictures.module.css';
import { Button } from '@/components/kit';
import { inStyle, PICTURE_STYLES, stylesFor } from '@/lib/admin/pictureStyles';
import type { MediaAsset } from '@/lib/api/socialMedia';

/** What the post carries: one of the ready styles, or a picture of the owner's own. */
export type PictureChoice = { style: PictureStyle } | { assetId: string; /** What is known about it, when it was just picked or added */ asset?: MediaAsset };

const styleName = (style: PictureStyle) => PICTURE_STYLES.find(item => item.style === style)!.name;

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
        <div className={styles.own}><SavedPictures chosen={own ? [own] : []} onPick={asset => pick({ assetId: asset.id, asset })} /><AddPicture onAdded={asset => pick({ assetId: asset.id, asset })} /></div>
      </Dialog>
    </div>
  );
}
