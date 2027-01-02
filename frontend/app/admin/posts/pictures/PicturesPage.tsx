'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { DoneMessage, LoadingShape, NoPicture, NoServer, PostPicture } from '@/components/admin/kit';
import AddPicture from '@/components/admin/pictures/AddPicture';
import YourPictures, { size } from '@/components/admin/pictures/YourPictures';
import styles from '@/components/admin/pictures/pictures.module.css';
import { Box, ButtonLink } from '@/components/kit';
import { PICTURE_STYLES } from '@/lib/admin/pictureStyles';
import { useFigureForEachStyle } from '@/lib/admin/useFigures';
import { usePictureSpace } from '@/lib/hooks/useSocialMedia';

/** Cards and short videos made by a program on the owner's own computer. Read only when it is opened. */
const SocialStudio = dynamic(() => import('@/components/admin/social/SocialStudio'), { ssr: false, loading: () => <LoadingShape /> });

function MakeOne() {
  const { data, error, refetch, isFetching } = useFigureForEachStyle();
  if (!data && error) return <NoServer unknown='which figures the site has' onRetry={() => void refetch()} retrying={isFetching} />;
  return (
    <ul className={styles.styles}>
      {PICTURE_STYLES.map(({ style, name, note }) => {
        const figure = data?.[style];
        return (
          <li key={style} className={styles.style}>
            {figure ? <PostPicture figure={figure} /> : <NoPicture />}
            <b>{name}</b><span>{data && !figure ? 'No figure on the site fits this one right now.' : note}</span>
            {figure ? <ButtonLink href={`/admin/posts/new?figure=${encodeURIComponent(figure.key)}&style=${style}`}>Use it<span className='sr-only'>: {name}</span></ButtonLink> : <LoadingRoom done={!!data} />}
          </li>
        );
      })}
    </ul>
  );
}
/** Keeps the button's height while the figures load, so nothing below moves. */
const LoadingRoom = ({ done }: { done: boolean }) => done ? null : <div aria-hidden='true' style={{ height: 44 }} />;

export default function PicturesPage() {
  const space = usePictureSpace();
  const [added, setAdded] = useState(false), [videos, setVideos] = useState(false);
  return (
    <>
      <Box title='Make one'><MakeOne /></Box>
      <div className={styles.pair}>
        <Box title='Add your own'><AddPicture onAdded={() => setAdded(true)} /></Box>
        <Box title='Yours' meta={space.data && space.data.your_used_bytes > 0 && `${size(space.data.your_used_bytes)} of ${size(space.data.your_limit_bytes)} used`}>
          <YourPictures space={space.data} />
          {space.error && <p className={styles.note} style={{ marginTop: 14 }}>We can’t tell right now how much space is used, or if an upload stopped halfway.</p>}
        </Box>
      </div>
      <details className={styles.videos} onToggle={event => setVideos(event.currentTarget.open)}>
        <summary>Make a short video</summary>
        {videos && <SocialStudio />}
      </details>
      {added && <DoneMessage>Saved. It is in “Yours”, and you can use it in a post.</DoneMessage>}
    </>
  );
}
