import { NoPicture, PostPicture } from '@/components/admin/kit';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import type { PostFigure } from '@/components/admin/kit/types';
import styles from './posting.module.css';

/** Drawn at this size and made smaller as one picture, so its words keep the places they have on the real one. */
const DRAWN = 220;

/** The picture that goes with a post: the saved one, or the one drawn from its figure. */
export default function PostThumb({ assetId, figure, size }: { assetId: string | null; figure: PostFigure | null; size: number }) {
  return (
    <div className={styles.thumb} style={{ width: size, height: size }} aria-hidden='true'>
      {assetId ? <OwnPicture id={assetId} words={null} hidden wide />
        : figure ? <div style={{ width: DRAWN, transform: `scale(${size / DRAWN})`, transformOrigin: '0 0' }}><PostPicture figure={figure} size={DRAWN} /></div> : <NoPicture size={size} />}
    </div>
  );
}
