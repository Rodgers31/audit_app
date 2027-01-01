import { automaticMediaFormats } from '@/components/admin/social/automaticMediaFormat';
import { resolveContent } from '@/components/admin/social/socialDocument';
import type { PostFigure } from '@/components/admin/kit/types';
import { pictureName, shownBy, stillShows } from '@/lib/admin/pictureMatch';
import type { MediaReference, SocialAccount, SocialDocument } from '@/lib/api/social';
import type { MediaAsset } from '@/lib/api/socialMedia';

/** The saved pictures we know something about, by their id */
export type Known = ReadonlyMap<string, MediaAsset>;

/** An old picture: made from a figure, and beside words, or beside another figure, that say something else. */
const isOld = (words: string, known: Known, figure: PostFigure | null) => ({ asset_id }: MediaReference) => {
  const asset = known.get(asset_id), shown = shownBy(asset);
  return !!shown && (!stillShows(words, shown.sentence) || !!figure && asset!.filename !== pictureName(figure, shown.style));
};

/** The post without its old pictures, on every account. The same post when there are none. */
export function withoutOld(document: SocialDocument, known: Known, figure: PostFigure | null): SocialDocument {
  const media = document.master.media.filter(item => !isOld(document.master.text, known, figure)(item));
  let changed = media.length !== document.master.media.length;
  const targets = document.targets.map(target => {
    const own = target.overrides.media?.value, left = own?.filter(item => !isOld(target.overrides.text?.value ?? document.master.text, known, figure)(item));
    if (!own || left!.length === own.length) return target;
    changed = true;
    const { media: _, ...overrides } = target.overrides;
    return { ...target, overrides: left!.length ? { ...overrides, media: { mode: 'replace' as const, value: left! } } : overrides };
  });
  return changed ? { ...document, master: { ...document.master, media }, targets } : document;
}

/** An account whose own words say something else goes without the picture the others get. */
export const withoutMismatch = (document: SocialDocument, known: Known): SocialDocument => ({
  ...document, targets: document.targets.map(target => {
    const { text, media } = resolveContent(document.master, target), left = media.filter(item => !isOld(text, known, null)(item));
    return left.length === media.length ? target : { ...target, overrides: { ...target.overrides, media: { mode: 'replace' as const, value: left } } };
  }),
});

/** Each account gets the words, the picture or the video as what it is. */
export function inRightFormat(document: SocialDocument, accounts: SocialAccount[], known: Known): SocialDocument {
  const kinds = new Map(Array.from(known, ([id, asset]) => [id, asset.mime_type ?? '']));
  const next = automaticMediaFormats(document, accounts, kinds);
  return { ...next, targets: next.targets.map(target => {
    const { media } = resolveContent(document.master, target);
    // An account that hasn't said what it takes keeps its choice, unless that can't be true any more.
    if (!media.length) return target.format === 'text' ? target : { ...target, format: 'text' as const };
    return target.format === 'text' && media.every(item => kinds.get(item.asset_id)?.startsWith('image/')) ? { ...target, format: media.length === 1 ? 'image' as const : 'carousel' as const } : target;
  }) };
}
