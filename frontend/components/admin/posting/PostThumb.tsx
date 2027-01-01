import { NoPicture, PostPicture } from '@/components/admin/kit';
import OwnPicture from '@/components/admin/pictures/OwnPicture';
import type { PostFigure } from '@/components/admin/kit/types';
import styles from './posting.module.css';

/** The picture that goes with a post: the saved one, or the one drawn from its figure. */
export default function PostThumb({ assetId, figure, size }: { assetId: string | null; figure: PostFigure | null; size: number }) {
  return (
    <div className={styles.thumb} style={{ width: size, height: size }} aria-hidden='true'>
      {assetId ? <OwnPicture id={assetId} words={null} hidden wide />
        : figure ? <PostPicture figure={figure} size={size} /> : <NoPicture size={size} />}
    </div>
  );
}
