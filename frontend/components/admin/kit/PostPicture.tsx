import { Stamp } from '@/components/kit';
import { piecePath, wavePath } from '@/components/kit/geometry';
import { firstShare, keepAmounts, NOTE, pictureSizes, sourceSize, squares, tornAt, type PictureSizes } from '@/lib/admin/pictureFit';
import type { FigurePicture, PostFigure } from './types';
import styles from './postPicture.module.css';

const sized = (size: number) => ({ '--size': size.toFixed(1) }) as React.CSSProperties;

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
function Note({ picture, sizes }: { picture: FigurePicture; sizes: PictureSizes }) {
  const share = firstShare(picture);
  if (share === null) return null;
  const { wide: W, tall: H, gap } = NOTE, room = W - gap, cut = tornAt(share);
  const [left, right] = picture.parts;
  return (
    <svg viewBox={`0 0 ${W} ${H + 6}`} className={styles.note}>
      <g data-piece='first'>
        <path d={piecePath(0, cut, H, null, 1, 7)} />
        <path d={wavePath(cut, H)} className={styles.waves} clipPath='inset(0)' />
        <text x={cut / 2} y={H / 2} fontSize={sizes.note[0]}>{left.value}</text>
      </g>
      <g data-piece='rest' transform={`translate(${gap} 3)`}>
        <path d={piecePath(cut, room, H, 1, null, 7)} />
        <text x={(cut + room) / 2} y={H / 2} fontSize={sizes.note[1]}>{right.value}</text>
      </g>
    </svg>
  );
}

function Drawing({ picture, sizes }: { picture: FigurePicture; sizes: PictureSizes }) {
  const { style, big, parts } = picture, top = keepAmounts(picture.top), bottom = keepAmounts(picture.bottom);
  const at = (size: number) => sized(size * sizes.scale);
  if (style === 'note') {
    return <><p className={styles.headline} style={at(31)}>{top}</p><Note picture={picture} sizes={sizes} />{bottom && <p className={styles.after} style={at(21)}>{bottom}</p>}</>;
  }
  if (style === 'receipt') {
    return <>
      <p className={styles.headline} style={at(27)}>{top}</p>
      <dl className={styles.receipt} style={at(14)}>{parts.map(part => <div key={part.label}><dt>{part.label}</dt><dd>{part.value}</dd></div>)}</dl>
      {bottom && <p className={styles.small} style={at(20)}>{bottom}</p>}
    </>;
  }
  if (style === 'stamp') {
    const shown = squares(picture);
    return <>
      <p className={styles.headline} style={at(36)}>{top}</p>
      <div className={styles.stamp} style={sized(sizes.stamp)}><Stamp text={big} tone={picture.tone === 'bad' ? 'bad' : 'good'} size='large' /></div>
      {bottom && <p className={styles.small} style={at(20)}>{bottom}</p>}
      {shown && <div className={styles.squares}>{Array.from({ length: shown.all }, (_, i) => <i key={i} data-first={i < shown.first || undefined} />)}</div>}
    </>;
  }
  if (style === 'bar') {
    const share = firstShare(picture);
    return <>
      {top && <p className={styles.headline} style={at(25)}>{top}</p>}
      <p className={styles.big} style={at(42)}>{keepAmounts(big)}</p>
      <p className={styles.under} style={at(24)}>{bottom}</p>
      {share !== null && <div className={styles.bar}><i style={{ width: `${share * 100}%` }} /></div>}
    </>;
  }
  return <>
    <p className={styles.headline} style={at(25)}>{top}</p>
    <p className={styles.big} data-one style={sized(sizes.big)}>{big}</p>
    <p className={styles.headline} style={at(25)}>{bottom}</p>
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
 * space, up to 1080 px. It looks the same in light and dark, because it is the
 * picture that goes out. Under 200 px the source line is left out, as it can't be
 * read there; whatever shows a small one has the source beside it. Under 130 px it
 * is drawn at 220 px and shrunk as one picture, so nothing in it can move.
 */
export default function PostPicture({ figure, size }: {
  figure: Pick<PostFigure, 'picture' | 'sentence' | 'source' | 'early'>;
  /** The widest it may be, in px. Left out, it fills its space. */
  size?: number;
}) {
  const source = pictureSource(figure), sizes = pictureSizes(figure.picture);
  return (
    <div role='img' aria-label={`${figure.sentence} ${source}.`} className={styles.space} style={size ? { maxWidth: size } : undefined}>
      <div aria-hidden='true' className={styles.picture} data-style={figure.picture.style} data-tone={figure.picture.tone ?? (figure.picture.style === 'stamp' ? 'good' : 'bad')}
        style={{ '--small': sizes.small, '--source': sourceSize(source) } as React.CSSProperties}>
        <div className={styles.flag}><i /><i /><i /></div>
        <div className={styles.inside}><Drawing picture={figure.picture} sizes={sizes} /></div>
        <div className={styles.foot}><span>{source}</span><b><i>AG</i>AUDITGAVA</b></div>
      </div>
    </div>
  );
}
