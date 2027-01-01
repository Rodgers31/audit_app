'use client';
import { MediaReference } from '@/lib/api/social';
import { MediaAsset } from '@/lib/api/socialMedia';
import { useMediaCapabilities } from '@/lib/hooks/useSocialMedia';
import { useEffect, useId, useRef, useState } from 'react';
import MediaPicker from './media/MediaPicker';
import MediaUpload from './media/MediaUpload';
import AssetPreview from './media/AssetPreview';
import styles from './social.module.css';

export default function SocialMedia({ media, onChange, label, contextKey = label, onBusyChange }: { media: MediaReference[]; onChange: (media: MediaReference[], selectedAsset?: MediaAsset) => void; label: string; contextKey?: string; onBusyChange?: (busy: boolean) => void }) {
  const descriptionId = useId();
  const capabilities = useMediaCapabilities();
  const [mode, setMode] = useState<'upload' | 'library'>();
  const [busy, setBusy] = useState(false);
  const current = useRef({ media, onChange, contextKey, onBusyChange });
  current.current = { media, onChange, contextKey, onBusyChange };
  useEffect(() => () => current.current.onBusyChange?.(false), []);
  function uploadBusy(value: boolean) { setBusy(value); current.current.onBusyChange?.(value); }
  function select(asset: MediaAsset) {
    if (asset.state !== 'ready') return;
    const latest = current.current;
    if (!latest.media.some(item => item.asset_id === asset.id)) latest.onChange([...latest.media, { asset_id: asset.id, alt_text: asset.default_alt_text, caption_asset_id: null }], asset);
    setMode(undefined); setBusy(false);
  }
  function move(index: number, delta: number) {
    const next = [...media]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; onChange(next);
  }
  return <div className={styles.fields}>
    <div className={styles.actions}><button type='button' className={styles.button} disabled={busy || !capabilities.data?.upload_available} aria-expanded={mode === 'upload'} aria-describedby={descriptionId} onClick={() => setMode(mode === 'upload' ? undefined : 'upload')}>Add a picture or video</button><button type='button' className={styles.button} disabled={busy || !capabilities.data?.library_available} aria-expanded={mode === 'library'} aria-describedby={descriptionId} onClick={() => setMode(mode === 'library' ? undefined : 'library')}>Pick one you added before</button></div>
    <p className={styles.muted} id={descriptionId}>{capabilities.isPending ? 'Checking if pictures can be added…' : capabilities.error ? 'We can’t tell right now if pictures can be added. The ones here are kept.' : capabilities.data?.upload_available ? 'Add one from this device, or pick one you added before.' : capabilities.data?.library_available ? 'New pictures and videos can’t be added yet. You can still pick one you added before.' : 'Pictures and videos can’t be added yet. The ones here are kept.'}</p>
    {capabilities.error && <button type='button' className={styles.button} onClick={() => void capabilities.refetch()}>Check again</button>}
    {mode === 'upload' && capabilities.data && <MediaUpload contextKey={contextKey} capabilities={capabilities.data} onSelect={select} onClose={() => setMode(undefined)} onBusy={uploadBusy} />}
    {mode === 'library' && <MediaPicker selected={media.map(item => item.asset_id)} onSelect={select} onClose={() => setMode(undefined)} />}
    {!media.length && <p className={styles.muted}>No pictures or videos yet.</p>}
    <ol className={styles.mediaList}>{media.map((asset, index) => <li className={styles.mediaItem} key={`${asset.asset_id}-${index}`}>
      <span className={styles.mediaId}>{index + 1}. File {asset.asset_id}</span>
      <AssetPreview id={asset.asset_id} alt={asset.alt_text} />
      <label>{label} picture {index + 1}, described for blind readers<input maxLength={2000} disabled={busy} value={asset.alt_text ?? ''} onChange={e => onChange(media.map((item, i) => i === index ? { ...item, alt_text: e.target.value } : item))} /></label>
      <button type='button' className={styles.button} disabled={busy || asset.alt_text == null} aria-label={`Remove the description of ${label} picture ${index + 1}`} onClick={() => onChange(media.map((item, i) => i === index ? { ...item, alt_text: null } : item))}>Remove the description</button>
      {asset.caption_asset_id && <p className={styles.muted}>Captions file: {asset.caption_asset_id}</p>}
      <div className={styles.mediaControls}><button type='button' className={styles.button} disabled={busy || index === 0} aria-label={`Move ${label} picture ${index + 1} earlier`} onClick={() => move(index, -1)}>Earlier</button><button type='button' className={styles.button} disabled={busy || index === media.length - 1} aria-label={`Move ${label} picture ${index + 1} later`} onClick={() => move(index, 1)}>Later</button><button type='button' className={styles.button} disabled={busy} aria-label={`Remove ${label} picture ${index + 1}`} onClick={() => onChange(media.filter((_, i) => i !== index))}>Remove</button></div>
    </li>)}</ol>
  </div>;
}
