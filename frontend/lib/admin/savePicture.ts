import { pictureSource } from '@/components/admin/kit/PostPicture';
import { confirmUpload, recoverUpload, retainUpload } from '@/components/admin/social/media/uploadRecovery';
import type { PictureStyle, PostFigure } from '@/components/admin/kit/types';
import { SocialApiError } from '@/lib/api/social';
import { mediaFileDigest } from '@/lib/api/socialCommandRecovery';
import { MediaAsset, MediaCapabilities, MediaMime, putMediaFile, socialMediaApi } from '@/lib/api/socialMedia';

/** What a blind reader hears instead of the picture: the figure and where it is from. */
export const pictureWords = (figure: Pick<PostFigure, 'sentence' | 'source' | 'early'>) => `${figure.sentence} ${pictureSource(figure)}.`;

/** "a JPEG or PNG picture, or an MP4 video" */
export const kinds = ({ allowed_mime_types: types }: Pick<MediaCapabilities, 'allowed_mime_types'>) =>
  ['a JPEG or PNG picture', types.includes('video/mp4') && 'an MP4 video'].filter(Boolean).join(', or ');

/** The picture file from our own server, by the figure's key. */
export async function fetchPicture(figure: PostFigure, style: PictureStyle | null, signal?: AbortSignal): Promise<File> {
  const query = new URLSearchParams({ key: figure.key, ...(style && style !== figure.picture.style ? { style } : {}) });
  const answer = await fetch(`/admin/posts/pictures/file?${query}`, { cache: 'no-store', redirect: 'error', signal });
  if (!answer.ok || answer.headers.get('content-type') !== 'image/jpeg') throw new SocialApiError('PICTURE_UNAVAILABLE', 'We couldn’t make the picture. Try again.', [], [], true);
  const name = figure.key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
  return new File([await answer.blob()], `auditgava-${name || 'figure'}-${style ?? figure.picture.style}.jpg`, { type: 'image/jpeg' });
}

/**
 * Puts one picture in the store: ask for a place, send it, have it checked.
 * Every step is remembered in this tab, so trying again after a lost answer
 * finishes the same upload and never takes the space twice.
 */
export async function storePicture({ file, words, actor, capabilities, signal }: {
  file: File; words: string; actor: string; capabilities: MediaCapabilities; signal?: AbortSignal;
}): Promise<MediaAsset> {
  if (!capabilities.upload_available) throw new SocialApiError('MEDIA_DISABLED', 'Pictures can’t be saved yet.');
  if (!capabilities.allowed_mime_types.includes(file.type as MediaMime)) throw new SocialApiError('MEDIA_TYPE', `Use ${kinds(capabilities)}.`);
  const most = file.type === 'video/mp4' ? capabilities.max_video_bytes : capabilities.max_image_bytes;
  if (!file.size || file.size > most) throw new SocialApiError('MEDIA_SIZE', `Use one under ${Math.floor(most / 1024 / 1024)} MB.`);
  let step = recoverUpload(actor, JSON.stringify(['pictures', file.name, file.type, file.size, words, await mediaFileDigest(file)]));
  const keep = (next: typeof step) => { step = next; retainUpload(actor, next); };
  if (!step.stored) {
    const place = await socialMediaApi.initiate({ filename: file.name, declared_mime_type: file.type as MediaMime, declared_size: file.size, alt_text: words }, step.initiateKey, signal);
    keep({ ...step, assetId: place.asset.id, version: place.asset.version });
    await putMediaFile(place, file, signal);
    keep({ ...step, stored: true });
  }
  const asset = await socialMediaApi.complete(step.assetId!, step.version!, step.completeKey, signal);
  confirmUpload(actor, step);
  return asset;
}

/** The saved picture for a figure, in a style: made on our server, then put in the store. */
export const saveFigurePicture = async (figure: PostFigure, style: PictureStyle | null, to: { actor: string; capabilities: MediaCapabilities; signal?: AbortSignal }) =>
  storePicture({ ...to, file: await fetchPicture(figure, style, to.signal), words: pictureWords(figure) });
