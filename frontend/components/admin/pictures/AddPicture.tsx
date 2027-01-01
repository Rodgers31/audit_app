'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/kit';
import { plainError } from '@/components/admin/posts/words';
import { kinds, storePicture } from '@/lib/admin/savePicture';
import { toSocialError } from '@/lib/api/social';
import type { MediaAsset } from '@/lib/api/socialMedia';
import { mediaKeys, useMediaAccess, useMediaCapabilities, usePictureSpace } from '@/lib/hooks/useSocialMedia';
import styles from './pictures.module.css';

/** Drop a file or choose one, describe it, and it is saved. Says why when it can't be. */
export default function AddPicture({ onAdded, onBusy }: { onAdded: (asset: MediaAsset) => void; /** While one is being saved */ onBusy?: (busy: boolean) => void }) {
  const { actor } = useMediaAccess(), client = useQueryClient();
  const capabilities = useMediaCapabilities(), space = usePictureSpace();
  const [file, setFile] = useState<File | null>(null), [shown, setShown] = useState<string | null>(null);
  const [words, setWords] = useState(''), [wrong, setWrong] = useState(''), [over, setOver] = useState(false), [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null), leaving = useRef<AbortController | null>(null);
  const tell = useRef(onBusy), added = useRef(onAdded);
  useEffect(() => { tell.current = onBusy; added.current = onAdded; });
  useEffect(() => { tell.current?.(busy); }, [busy]);

  useEffect(() => {
    if (!file) return setShown(null);
    const address = URL.createObjectURL(file);
    setShown(address); box.current?.focus();
    return () => URL.revokeObjectURL(address);
  }, [file]);
  useEffect(() => () => { leaving.current?.abort(); tell.current?.(false); }, []);

  const can = capabilities.data;
  const off = capabilities.isPending ? null : !can ? 'We can’t reach the picture store, so nothing can be added right now.'
    : can.upload_available ? null : space.data?.reason === 'checker_missing' ? 'Pictures can’t be saved yet. The server can’t check them.' : 'Pictures can’t be saved yet. The picture store is off.';
  const ready = !!can?.upload_available;
  const take = (next: File | undefined) => {
    if (!next || !can || !ready) return;
    const known = can.allowed_mime_types as string[], most = next.type === 'video/mp4' ? can.max_video_bytes : can.max_image_bytes;
    if (!known.includes(next.type)) return setWrong(`Use ${kinds(can)}.`);
    if (!next.size || next.size > most) return setWrong(`Use one under ${Math.floor(most / 1024 / 1024)} MB.`);
    setWrong(''); setWords(''); setFile(next);
  };
  async function save() {
    if (!file || !can || !ready || !actor || busy || !words.trim()) return;
    const control = leaving.current = new AbortController();
    setBusy(true); setWrong('');
    try {
      const asset = await storePicture({ file, words: words.trim(), actor, capabilities: can, signal: control.signal });
      if (control.signal.aborted) return;
      setFile(null); setWords(''); added.current(asset);
    } catch (error) {
      if (!control.signal.aborted) setWrong(plainError(toSocialError(error)));
    } finally {
      // A failed one still takes space, so the count is read again either way.
      if (!control.signal.aborted) { setBusy(false); void client.invalidateQueries({ queryKey: mediaKeys.root(actor) }); }
    }
  }

  if (file) {
    return (
      <form className={styles.describe} onSubmit={event => { event.preventDefault(); void save(); }}>
        {shown && (file.type === 'video/mp4'
          ? <video className={styles.thumb} src={shown} muted playsInline aria-hidden='true' />
          // eslint-disable-next-line @next/next/no-img-element -- the file on this computer, not yet saved
          : <img className={styles.thumb} src={shown} alt='' />)}
        <div>
          <label>Describe it, for people who can’t see it
            <textarea ref={box} value={words} maxLength={1000} required disabled={busy} onChange={event => setWords(event.target.value)} />
          </label>
          {wrong && <p role='alert' className={styles.wrong}>{wrong}</p>}
          {off && <p className={styles.note}>{off}</p>}
          <div className={styles.buttons}>
            <Button kind='main' type='submit' disabled={busy || !ready || !words.trim()}>{busy ? 'Saving…' : wrong ? 'Try again' : 'Save it'}</Button>
            <Button disabled={busy} onClick={() => { setFile(null); setWrong(''); }}>Choose another</Button>
          </div>
        </div>
      </form>
    );
  }
  return (
    <div className={styles.drop} data-over={over || undefined}
      onDragOver={event => { if (ready) { event.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={event => { event.preventDefault(); setOver(false); take(event.dataTransfer.files[0]); }}>
      <b>Drop a picture or video here</b>
      <span>{off ?? 'You will be asked to describe it, for people who can’t see it'}</span>
      <input ref={input} type='file' hidden accept={can?.allowed_mime_types.join(',')} onChange={event => { take(event.target.files?.[0]); event.target.value = ''; }} aria-label='Choose a file' />
      <Button disabled={!ready} onClick={() => input.current?.click()}>Choose a file</Button>
      {wrong && <p role='alert' className={styles.wrong}>{wrong}</p>}
    </div>
  );
}
