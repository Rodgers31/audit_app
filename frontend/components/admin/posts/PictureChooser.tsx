'use client';

import PostPicture from '@/components/admin/kit/PostPicture';
import type { PostFigure, PictureStyle } from '@/components/admin/kit/types';

/** What the post carries: one of the ready styles, or a picture of the owner's own. */
export type PictureChoice = { style: PictureStyle } | { assetId: string };

/**
 * The picture for a post. For now it shows the figure in its own style. Card 5
 * adds "Another style", "Use my own" and the saved file; these props stay.
 */
export default function PictureChooser({ figure, value, onChange }: {
  figure: PostFigure;
  /** Empty until something other than the figure's own style is chosen */
  value: PictureChoice | null;
  onChange: (choice: PictureChoice) => void;
}) {
  return <PostPicture figure={figure} />;
}
