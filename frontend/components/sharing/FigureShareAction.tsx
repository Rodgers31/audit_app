'use client';

import InfoSheet from '@/components/ui/InfoSheet';
import { useLang } from '@/lib/i18n/LangProvider';
import { FIGURE_SHARE_MESSAGES } from '@/lib/i18n/messages/figureShare';
import { preparePublicFigure, type PublicFigureShareInput } from '@/lib/sharing/figureShare';
import { Share2 } from 'lucide-react';
import { useState } from 'react';
import FigureShareCard from './FigureShareCard';

export interface ShareableObservation {
  id: string;
  figure: PublicFigureShareInput | null;
}

export default function FigureShareAction({ observations, label }: {
  observations: readonly ShareableObservation[];
  label: string;
}) {
  const { lang } = useLang();
  const [selection, setSelection] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const candidates = observations.flatMap(({ id, figure }) => {
    const prepared = preparePublicFigure(figure);
    return prepared.status === 'ready' ? [{ id, input: figure, figure: prepared.figure }] : [];
  });
  const current = candidates.find(candidate => candidate.id === selection) ?? candidates[0];
  if (!current && !open) return null;

  const title = FIGURE_SHARE_MESSAGES.open[lang];
  const choose = FIGURE_SHARE_MESSAGES.chooseFigure[lang];

  return (
    <InfoSheet title={title} onDismiss={() => setOpen(false)} trigger={props => current && (
      <button {...props} type='button'
        className='audit-control min-w-11 max-w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good'
        aria-label={`${title} · ${label}`}
        onClick={() => { setOpen(true); props.onClick(); }}>
        <Share2 aria-hidden='true' size={16} className='shrink-0' />
        <span className='min-w-0 break-words'>{title}</span>
      </button>
    )}>
      {open && current && candidates.length > 1 && (
        <label className='block'>
          <span className='block font-semibold'>{choose}</span>
          <select value={current.id} onChange={event => setSelection(event.target.value)}
            className='audit-control w-full bg-surface-base'>
            {candidates.map(({ id, figure }) => (
              <option key={id} value={id}>{figure.metric} · {figure.period}</option>
            ))}
          </select>
        </label>
      )}
      {open && <FigureShareCard figure={current?.input ?? null} />}
    </InfoSheet>
  );
}
