import { Stamp } from '@/components/kit';
import { piecePath, wavePath } from '@/components/kit/geometry';
import type { FigurePicture, PostFigure } from './types';
import styles from './postPicture.module.css';

/** Everything is drawn on a 360 square and grows or shrinks with it. */
const WIDE = 316;
/** The largest size, up to `most`, at which words fit on one line. `each` is a letter's width next to its height. */
const fit = (words: string, most: number, width = WIDE, each = 0.36) => Math.min(most, width / (each * Math.max(1, words.length)));
const sized = (size: number) => ({ '--size': size.toFixed(1) }) as React.CSSProperties;

/** Every part's size, or nothing when one of them has none: a share can't be drawn from half the parts. */
function amounts(picture: FigurePicture): number[] | null {
  const all = picture.parts.map(part => part.amount);
  return all.length > 1 && all.every((amount): amount is number => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) ? all : null;
}
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
/** The first part's share of them all, from 0 to 1. */
function firstShare(picture: FigurePicture): number | null {
  const all = amounts(picture);
  return all && sum(all) > 0 ? all[0] / sum(all) : null;
}

/** The pile of unpaid bills from the site. */
function Bills() {
  return (
    <svg viewBox='0 0 132 104' className={styles.bills}>
      {Array.from({ length: 24 }, (_, i) => <rect key={i} x={1 + (i * 37) % 11} y={96 - i * 4} width='118' height='3.2' data-strong={i % 3 === 0 || undefined} />)}
      <path d='M0 101h132' strokeWidth='2' />
    </svg>
  );
}

/** The torn note from the site, in two pieces. */
function Note({ picture }: { picture: FigurePicture }) {
  const share = firstShare(picture);
  if (share === null) return null;
  const H = 110, gap = 12, room = WIDE - gap;
  // A very thin piece still has room for its number.
  const cut = Math.min(room - 52, Math.max(52, room * share));
  const [left, right] = picture.parts;
  const number = (words: string, width: number) => fit(words, 62, width - 22, 0.44);
  return (
    <svg viewBox={`0 0 ${WIDE} ${H + 6}`} className={styles.note}>
      <g data-piece='first'>
        <path d={piecePath(0, cut, H, null, 1, 7)} />
        <path d={wavePath(cut, H)} className={styles.waves} clipPath='inset(0)' />
        <text x={cut / 2} y={H / 2} fontSize={number(left.value, cut)}>{left.value}</text>
      </g>
      <g data-piece='rest' transform={`translate(${gap} 3)`}>
        <path d={piecePath(cut, room, H, 1, null, 7)} />
        <text x={(cut + room) / 2} y={H / 2} fontSize={Math.min(42, number(right.value, room - cut))}>{right.value}</text>
      </g>
    </svg>
  );
}

function Drawing({ picture }: { picture: FigurePicture }) {
  const { style, top, big, bottom, parts } = picture;
  const share = firstShare(picture);
  if (style === 'note') {
    return <><p className={styles.headline} style={sized(31)}>{top}</p><Note picture={picture} />{bottom && <p className={styles.after} style={sized(21)}>{bottom}</p>}</>;
  }
  if (style === 'receipt') {
    return <>
      <p className={styles.headline} style={sized(27)}>{top}</p>
      <dl className={styles.receipt}>{parts.map(part => <div key={part.label}><dt>{part.label}</dt><dd>{part.value}</dd></div>)}</dl>
      {bottom && <p className={styles.small}>{bottom}</p>}
    </>;
  }
  if (style === 'stamp') {
    // One square for each, when they can be counted at a glance.
    const each = amounts(picture), all = each?.every(Number.isInteger) ? sum(each) : 0;
    return <>
      <p className={styles.headline} style={sized(36)}>{top}</p>
      <div className={styles.stamp} style={sized(fit(big, 36, 240, 0.48))}><Stamp text={big} tone={picture.tone === 'bad' ? 'bad' : 'good'} size='large' /></div>
      {bottom && <p className={styles.small}>{bottom}</p>}
      {each && all > 1 && all <= 64 && <div className={styles.squares}>{Array.from({ length: all }, (_, i) => <i key={i} data-first={i < each[0] || undefined} />)}</div>}
    </>;
  }
  if (style === 'bar') {
    return <>
      {top && <p className={styles.headline} style={sized(25)}>{top}</p>}
      <p className={styles.big} style={sized(42)}>{big}</p>
      <p className={styles.under}>{bottom}</p>
      {share !== null && <div className={styles.bar}><i style={{ width: `${share * 100}%` }} /></div>}
    </>;
  }
  return <>
    <p className={styles.headline} style={sized(25)}>{top}</p>
    <p className={styles.big} data-one style={sized(fit(big, 56))}>{big}</p>
    <p className={styles.headline} style={sized(25)}>{bottom}</p>
    {picture.art === 'bills' && <Bills />}
  </>;
}

/** Stands where a picture would be, in the same square. */
export function NoPicture({ size }: { size?: number }) {
  return <div className={styles.none} style={size ? { maxWidth: size } : undefined}>No picture</div>;
}

/** "Controller of Budget, 2025/26, p. 52" */
export const pictureSource = ({ source, early }: Pick<PostFigure, 'source' | 'early'>) =>
  [source.label, source.page !== null && `p. ${source.page}`, early && 'early figure'].filter(Boolean).join(', ');

/**
 * The picture a post carries, made from one figure. A square as wide as its
 * space, from 130 px up to 1080 px. It looks the same in light and dark, because
 * it is the picture that goes out. Under 200 px the source line is left out, as
 * it can't be read there; whatever shows a small one has the source beside it.
 */
export default function PostPicture({ figure, size }: {
  figure: Pick<PostFigure, 'picture' | 'sentence' | 'source' | 'early'>;
  /** The widest it may be, in px. Left out, it fills its space. */
  size?: number;
}) {
  const source = pictureSource(figure);
  return (
    <div role='img' aria-label={`${figure.sentence} ${source}.`} className={styles.space} style={size ? { maxWidth: size } : undefined}>
      <div aria-hidden='true' className={styles.picture} data-style={figure.picture.style} data-tone={figure.picture.tone ?? (figure.picture.style === 'stamp' ? 'good' : 'bad')}>
        <div className={styles.flag}><i /><i /><i /></div>
        <div className={styles.inside}><Drawing picture={figure.picture} /></div>
        <div className={styles.foot}><span>{source}</span><b><i>AG</i>AUDITGAVA</b></div>
      </div>
    </div>
  );
}
