import { useId, type CSSProperties, type ReactNode } from 'react';
import { piecePath, squarify, tearPoints, wavePath } from './geometry';
import { TONES, type Tone } from './tones';
import styles from './kit.module.css';

/**
 * The family of pictures. Each means one thing, on every page. Each takes
 * `label`: the sentence a screen reader says in place of the drawing.
 */

type Size = { width: number; height: number };

function usePictureId() {
  return `kit${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** The widths a picture is drawn at. kit.module.css has one rule for each. */
const WIDTHS = [160, 240, 280, 320, 440, 560, 640, 800, 960, 1120] as const;
/** From this width up a picture has its full layout. Below it, the phone's. */
const FULL = 440;
const PHONE_WIDTHS = [160, 240, 280, 320] as const;

interface Space { width: number; height: number; /** The phone's layout */ small: boolean; /** False only when the space is too narrow for any words */ words: boolean; id: string }

/**
 * Draws once for each width, and the stylesheet shows the one that fits the space the picture has.
 * A drawing is only ever scaled up, so words set at 13px or more stay that size or larger.
 */
function Picture({ label, wide, phone, draw, widths = WIDTHS }: {
  label: string;
  wide: Size;
  phone: Size;
  draw: (space: Space) => { width: number; height: number; body: ReactNode };
  widths?: readonly number[];
}) {
  const id = usePictureId();
  const family = (steps: readonly number[], name: string, only?: string) => [0, ...steps].map((step, i, all) => {
    const small = name === 'p' && step < FULL;
    const drawnAt = step || 120;
    const height = small ? phone.height : Math.max(Math.min(wide.height, phone.height), (wide.height * drawnAt) / wide.width);
    const { width, height: tall, body } = draw({ width: drawnAt, height, small, words: step > 0, id: `${id}${name}${step}` });
    return <svg key={`${name}${step}`} viewBox={`0 0 ${width} ${tall.toFixed(1)}`} aria-hidden='true' focusable='false' className={only}
      data-from={step || undefined} data-to={all[i + 1]}>{body}</svg>;
  });
  const full = widths.filter(width => width <= wide.width);
  const narrow = widths.filter(width => width < FULL && width <= Math.max(phone.width, PHONE_WIDTHS[0]));
  return (
    <div role='img' aria-label={label} className={`${styles.picture} ${styles.fit}`}>
      {wide.width >= FULL
        ? family([...narrow, ...full.filter(width => width >= FULL)], 'p')
        // A picture made for a small space has its own shape there, and the phone's shape on a phone.
        : <>{family(full.length ? full : [PHONE_WIDTHS[0]], 'w', styles.onWide)}{family(narrow, 'p', styles.onPhone)}</>}
    </div>
  );
}

/** Keeps a centered word inside the picture. */
const within = (x: number, words: string, letter: number, width: number) => {
  const half = Math.min(width / 2, (words.length * letter) / 2);
  return Math.min(width - half, Math.max(half, x));
};

function Words({ x, y, size, tone, anchor = 'middle', display = false, children, weight }: {
  x: number; y: number; size: number; tone: string; anchor?: 'start' | 'middle' | 'end';
  display?: boolean; children: ReactNode; weight?: number;
}) {
  return (
    <text x={x.toFixed(1)} y={y.toFixed(1)} textAnchor={anchor}
      className={display ? styles.svgFigure : styles.svgText}
      style={{ fontSize: `${size.toFixed(1)}px`, fill: tone, fontWeight: weight ?? (display ? 700 : 600) }}>{children}</text>
  );
}

const Waves = ({ width, height, strength = 0.16 }: Size & { strength?: number }) =>
  <path d={wavePath(width, height)} fill='none' stroke='#fff' strokeOpacity={strength} />;

const Rosette = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g fill='none' stroke='#fff' strokeOpacity='.34'>
    {Array.from({ length: 12 }, (_, i) => (
      <ellipse key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} rx={r.toFixed(1)} ry={(r * 0.34).toFixed(1)}
        transform={`rotate(${i * 15} ${x.toFixed(1)} ${y.toFixed(1)})`} />
    ))}
  </g>
);

export interface NotePiece {
  /** How much of the note this piece is. Any unit, as long as every piece uses it. */
  share: number;
  /** The figure written on the piece. Left off when the piece is too narrow, so also write it beside the note. */
  text?: string;
  /** Short lines beside the figure, when there is room. */
  lines?: readonly string[];
  tone: Tone;
}

function edges(pieces: readonly { share: number }[], width: number) {
  const total = pieces.reduce((sum, piece) => sum + Math.max(0, piece.share), 0);
  let x = 0;
  return [0, ...pieces.map(piece => (x += total ? (Math.max(0, piece.share) / total) * width : 0))];
}

function pieceWords(piece: NotePiece, left: number, right: number, height: number, big: number) {
  const width = right - left;
  if (!piece.text) return null;
  const size = Math.min(big, (width * 1.05) / Math.max(2, piece.text.length));
  if (size < 13) return null;
  const { on } = TONES[piece.tone];
  const figure = size * 0.43 * piece.text.length;
  const small = 14;
  if (piece.lines?.length) {
    const words = Math.max(...piece.lines.map(line => line.length)) * small * 0.54;
    if (width > figure + words + 44) {
      const start = left + Math.max(16, (width - figure - 10 - words) / 2);
      return <>
        <Words x={start} y={height / 2 + size * 0.35} size={size} tone={on} anchor='start' display>{piece.text}</Words>
        {piece.lines.map((line, i) => (
          <Words key={line} x={start + figure + 10} size={small} tone={on} anchor='start'
            y={height / 2 + small * 0.35 + (i - (piece.lines!.length - 1) / 2) * small * 1.25}>{line}</Words>
        ))}
      </>;
    }
  }
  return <Words x={(left + right) / 2} y={height / 2 + size * 0.35} size={size} tone={on} display>{piece.text}</Words>;
}

/** Money going out. Where it tears shows how much went where. Any number of pieces. */
export function TornNote({ pieces, label, wide = { width: 560, height: 84 }, phone = { width: 326, height: 56 }, big, rosettes = false }: {
  pieces: readonly NotePiece[]; label: string; wide?: Size; phone?: Size; big?: number; rosettes?: boolean;
}) {
  const shown = pieces.filter(piece => piece.share > 0);
  return <Picture label={label} wide={wide} phone={phone} draw={({ width: W, height: H, small, words, id }) => {
    const gap = small ? 7 : 9;
    const E = edges(shown, W - gap * Math.max(0, shown.length - 1) - 8);
    const span = E[E.length - 1];
    const size = small ? Math.min(big ?? 99, H * 0.44) : big ? (big * H) / wide.height : H * 0.48;
    return { width: W, height: H + 12, body: shown.map((piece, i) => {
      const [left, right] = [E[i], E[i + 1]];
      const tilt = i === 0 ? 0 : 1.6 * (i % 2 ? 1 : -1) * (right - left > span * 0.35 ? 0.55 : 1);
      return (
        <g key={i} transform={`translate(${i * gap} ${2 + 2 * (i % 2)}) rotate(${tilt.toFixed(2)} ${left.toFixed(1)} ${H})`}>
          <clipPath id={`${id}${i}`}><path d={piecePath(left, right, H, i === 0 ? null : i, i === shown.length - 1 ? null : i + 1)} /></clipPath>
          <g clipPath={`url(#${id}${i})`}>
            <rect x='-6' width={(span + 12).toFixed(1)} height={H} style={{ fill: TONES[piece.tone].fill }} />
            <Waves width={span} height={H} />
            {rosettes && E.slice(1, -1).map(edge => <Rosette key={edge} x={edge} y={H / 2} r={H * 0.33} />)}
            <rect x='6.5' y='6.5' width={Math.max(0, span - 13).toFixed(1)} height={H - 13} rx='3' fill='none' stroke='#fff' strokeOpacity='.5' />
            {words && pieceWords(piece, left, right, H, size)}
          </g>
        </g>
      );
    }) };
  }} />;
}

/** The same torn note as a slim bar: one share spent, the rest left. */
export function TornStrip({ percent, text, restText, tone, label, height = 44 }: {
  /** 0 to 100. The bar stops at 100 when more was spent, so say the real share in words. */
  percent: number;
  text: string;
  restText?: string;
  tone: Tone;
  label: string;
  height?: number;
}) {
  const share = Math.min(100, Math.max(0, percent));
  // Words go on the spent part when they fit there, else on the part that is left. 13px words need about 7.8px a letter.
  const fits = (words: string, part: number, width: number) => (width * part) / 100 > words.length * 7.5 + 16;
  const place = (words: string, part: number) => fits(words, part, 326) ? '' : fits(words, part, 560) ? styles.onWide : null;
  const inside = share > 0 ? place(text, share) : null;
  const outside = inside === '' ? null : inside === null ? '' : styles.onPhone;
  const rest = restText ? place(restText, 100 - share) : null;
  const edge = tearPoints(height, 1, 3.6);
  const cut = `polygon(0 0, ${edge.map(([y, dx]) => `calc(100% + ${(dx - 4).toFixed(1)}px) ${y.toFixed(1)}px`).join(', ')}, 0 100%)`;
  const keep = `polygon(${[...edge].reverse().map(([y, dx]) => `${(dx + 4).toFixed(1)}px ${y.toFixed(1)}px`).join(', ')}, 100% 0, 100% 100%)`;
  const torn = share < 100;
  return (
    <div role='img' aria-label={label} className={styles.strip} style={{ height }}>
      {share > 0 && <div className={styles.stripSpent} style={{ width: `${share}%`, background: TONES[tone].fill, color: TONES[tone].on, clipPath: torn ? cut : undefined }}>
        <svg width='1400' height={height} aria-hidden='true' focusable='false'><Waves width={1400} height={height} strength={0.2} /></svg>
        {inside !== null && <span className={inside}>{text}</span>}
      </div>}
      {torn && <div className={styles.stripLeft} style={{ clipPath: share > 0 ? keep : undefined }}>
        {outside !== null ? <span className={outside}>{text}</span> : rest !== null && <span className={rest}>{restText}</span>}
        {outside === styles.onPhone && rest !== null && <span className={styles.onWide}>{restText}</span>}
      </div>}
    </div>
  );
}

/** Money coming in, from different places. `gap` is money that never came. */
export function TapedNote({ pieces, gap, label, wide = { width: 560, height: 84 }, phone = { width: 326, height: 56 }, big }: {
  pieces: readonly NotePiece[]; gap?: { share: number; text?: string }; label: string; wide?: Size; phone?: Size; big?: number;
}) {
  const shown = pieces.filter(piece => piece.share > 0);
  return <Picture label={label} wide={wide} phone={phone} draw={({ width: W, height: H, small, words, id }) => {
    const all = [...shown, ...(gap && gap.share > 0 ? [{ share: gap.share }] : [])];
    const E = edges(all, W - 14);
    const size = small ? Math.min(big ?? 99, H * 0.44) : big ? (big * H) / wide.height : H * 0.48;
    const scale = Math.max(0.62, H / 128);
    const tape = (x: number, y: number, turn: number) => (
      <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn}) scale(${scale.toFixed(2)})`}>
        <path d='M-27 -10L-24.5 -7L-27 -4L-24.5 -1L-27 2L-24.5 5L-27 8L-26 10H27L24.5 7L27 4L24.5 1L27 -2L24.5 -5L27 -8L26 -10Z' fill='#f3e3b0' fillOpacity='.9' stroke='#b99a4b' strokeOpacity='.6' />
        <path d='M-22 -5H22' stroke='#fff' strokeOpacity='.45' strokeWidth='2' />
      </g>
    );
    const last = E[shown.length];
    return { width: W, height: H + 16, body: <g transform='translate(1 7)'>
      {shown.map((piece, i) => {
        const [left, right] = [E[i], E[i + 1]];
        const tilt = i === 0 ? 0 : (i % 2 ? 1.1 : -0.9) * (right - left > W * 0.3 ? 0.5 : 1);
        return (
          <g key={i} transform={`translate(${i * 1.5} ${[0, 3, -2, 2, -3][i % 5]}) rotate(${tilt.toFixed(2)} ${left.toFixed(1)} ${H / 2})`}>
            <clipPath id={`${id}${i}`}><rect x={left.toFixed(1)} width={(right - left).toFixed(1)} height={H} rx='3' /></clipPath>
            <g clipPath={`url(#${id}${i})`}>
              <rect width={W} height={H} style={{ fill: TONES[piece.tone].fill }} />
              <Waves width={W} height={H} />
              {E.slice(1, shown.length).map(edge => <Rosette key={edge} x={edge} y={H / 2} r={H * 0.33} />)}
              <rect x='6.5' y='6.5' width={Math.max(0, last - 13).toFixed(1)} height={H - 13} rx='3' fill='none' stroke='#fff' strokeOpacity='.5' />
              {words && pieceWords(piece, left, right, H, size)}
            </g>
          </g>
        );
      })}
      {gap && gap.share > 0 && <>
        <rect x={(last + 8).toFixed(1)} y='4' width={Math.max(4, E[E.length - 1] - last - 8).toFixed(1)} height={H - 8} rx='3' fill='none' strokeWidth='1.8' strokeDasharray='7 6' style={{ stroke: 'var(--kit-dash)' }} />
        {words && gap.text && pieceWords({ share: 1, text: gap.text, tone: 'left' }, last + 8, E[E.length - 1], H, size)}
      </>}
      {shown.slice(1).map((_, i) => {
        const x = E[i + 1] + (i + 1) * 1.5;
        return <g key={i}>{tape(x, H * 0.13, i % 2 ? 4 : -5)}{tape(x, H * 0.87, i % 2 ? -4 : 5)}</g>;
      })}
    </g> };
  }} />;
}

export interface SlipLine { label: string; value: string; /** Only for the line that is wrong */ wrong?: boolean }

function SlipEdge({ top = false }: { top?: boolean }) {
  const id = usePictureId();
  const line = top ? 'M0 9L8 1L16 9' : 'M0 0L8 8L16 0';
  return (
    <svg className={styles.slipEdge} width='100%' height='9' aria-hidden='true' focusable='false'>
      <pattern id={id} width='16' height='9' patternUnits='userSpaceOnUse'>
        <path d={`${line}Z`} style={{ fill: 'var(--kit-paper)' }} />
        <path d={line} fill='none' strokeWidth='1.2' style={{ stroke: 'var(--kit-paper-line)' }} />
      </pattern>
      <rect width='100%' height='9' fill={`url(#${id})`} />
    </svg>
  );
}

/** A sum you can check yourself, line by line. Plain text, so it needs no separate label. */
export function TillSlip({ title, lines, total, note, compact = false }: {
  title: string; lines: readonly SlipLine[]; total?: SlipLine; note?: string; compact?: boolean;
}) {
  return (
    <div className={`${styles.slip} ${compact ? styles.slipCompact : ''}`}>
      <SlipEdge top />
      <div className={styles.slipPaper}>
        <p className={styles.slipTitle}>{title}</p>
        <dl className={styles.slipLines}>
          {lines.map(line => (
            <div key={line.label} className={line.wrong ? styles.slipWrong : undefined}><dt>{line.label}</dt><dd>{line.value}</dd></div>
          ))}
          {total && <div className={`${styles.slipTotal} ${total.wrong ? styles.slipWrong : ''}`}><dt>{total.label}</dt><dd>{total.value}</dd></div>}
        </dl>
        {note && <p className={styles.slipNote}>{note}</p>}
      </div>
      <SlipEdge />
    </div>
  );
}

export type StampTone = 'good' | 'warning' | 'bad' | 'black';

/** The ink stamp alone. `text` may have a line break (\n). */
export function Stamp({ text, tone, size = 'normal', label }: {
  text: string; tone: StampTone; size?: 'small' | 'normal' | 'large'; label?: string;
}) {
  const id = usePictureId();
  return (
    <span className={`${styles.stamp} ${styles[`stamp_${tone}`]} ${styles[`stamp_${size}`]}`} style={{ filter: `url(#${id})` }}
      role={label ? 'img' : undefined} aria-label={label}>
      <svg width='0' height='0' className={styles.stampInk} aria-hidden='true'>
        <filter id={id} x='-5%' y='-5%' width='110%' height='110%'>
          <feTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='2' seed='4' result='n' />
          <feColorMatrix in='n' type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -9 6.1' result='k' />
          <feComposite in='SourceGraphic' in2='k' operator='in' />
        </filter>
      </svg>
      <span>{text}</span>
    </span>
  );
}

/** The auditor's one overall verdict, stamped on the file. */
export function StampedFile({ above, name, year, stamp, tone, label, size = 'large' }: {
  /** The small line over the name, such as "County Executive of" */
  above?: string;
  name: string;
  year: string;
  stamp: string;
  tone: StampTone;
  label: string;
  size?: 'small' | 'large';
}) {
  return (
    <div role='img' aria-label={label} className={`${styles.file} ${size === 'small' ? styles.fileSmall : ''}`}>
      <div className={styles.filePage} aria-hidden='true'>
        {above && <p className={styles.fileAbove}>{above}</p>}
        <p className={styles.fileName}>{name}</p>
        <p>{year}</p>
        <div className={styles.fileLines}><i /><i /><i /><i /><i /></div>
        <div className={styles.fileStamp}><Stamp text={stamp} tone={tone} size={size === 'small' ? 'normal' : 'large'} /></div>
      </div>
    </div>
  );
}

function sheets(count: number, x: number, base: number, width: number, thickness: number, fill: string, edge: string, seed: number, striped = false) {
  return Array.from({ length: Math.ceil(count) }, (_, i) => {
    const part = Math.min(1, count - i);
    const shift = Math.sin(i * 1.9 + seed) * width * 0.022 + Math.sin(i * 0.37 + seed) * width * 0.02;
    return <rect key={`${seed}-${i}`} x={(x + shift).toFixed(1)} y={(base - (i + 1) * thickness).toFixed(2)}
      width={(width * Math.max(0.12, part)).toFixed(1)} height={(thickness - 0.5).toFixed(2)} rx='.8' strokeWidth='.7'
      style={{ fill: striped && i % 2 === 0 ? edge : fill, stroke: edge }} />;
  });
}

const BILLS = ['var(--kit-sheet)', 'var(--kit-sheet-edge)'] as const;
const NOTES = ['var(--kit-green-mid)', 'var(--kit-note-edge)'] as const;

/** Unpaid bills. One sheet is KES 1 billion. Use the same `outOf` on two piles to compare them. */
export function PaperPile({ billions, label, outOf, kind = 'bills', maxWidth = 190 }: {
  billions: number; label: string;
  /** The tallest pile beside this one, in billions, so both are drawn to one scale */
  outOf?: number;
  kind?: 'bills' | 'notes';
  maxWidth?: number;
}) {
  const thickness = Math.min(3.75, 180 / Math.max(1, outOf ?? billions));
  const height = Math.max(8, Math.ceil(outOf ?? billions) * thickness) + 6;
  const [fill, edge] = kind === 'bills' ? BILLS : NOTES;
  return (
    <div role='img' aria-label={label} className={styles.picture} style={{ maxWidth }}>
      <svg viewBox={`0 0 190 ${height.toFixed(0)}`} aria-hidden='true' focusable='false'>
        {billions > 0 && sheets(billions, 8, height - 2, 170, thickness, fill, edge, 3, kind === 'bills')}
        <path d={`M0 ${(height - 1).toFixed(0)}H190`} strokeWidth='2' style={{ stroke: 'rgb(var(--c-neutral-text))' }} />
      </svg>
    </div>
  );
}

export interface PileAge { label: string; billions: number; text: string; /** The newest is 0, the oldest 3. Null when the report gives no date. */ age: 0 | 1 | 2 | 3 | null }

/** Unpaid bills by age, beside a year's budget. Both are one sheet for each KES 1 billion. */
export function BillsBesideBudget({ bills, budget, label }: {
  /** Ages from the oldest up. */
  bills: { text: string; caption: string; billions: number; ages?: readonly PileAge[] };
  budget?: { text: string; caption: string; billions: number };
  label: string;
}) {
  return <Picture label={label} wide={{ width: 640, height: 372 }} phone={{ width: 326, height: 372 }} widths={[240, 280, 320, 440, 560, 640]} draw={({ width: W, height: H, words }) => {
    const narrow = W < FULL;
    const tallest = Math.max(bills.billions, budget?.billions ?? 0, 1);
    const thickness = Math.min(8, 326 / Math.ceil(tallest));
    const width = W * (narrow ? 0.32 : 0.2625);
    const x2 = W * (narrow ? 0.675 : 0.6875);
    const amount = Math.min(30, W * 0.092);
    // Beside the pile: as far as the budget's pile and its figure, or to the edge above them.
    const budgetTop = budget ? H - budget.billions * thickness - 16 - amount : H;
    const ink = 'rgb(var(--c-neutral-text))';
    const muted = 'rgb(var(--c-neutral-muted))';
    const parts = bills.ages?.length ? bills.ages : [{ label: '', text: '', billions: bills.billions, age: 3 as const }];
    let base = H;
    const drawn = parts.filter(part => part.billions > 0).map(part => {
      const bottom = base;
      base -= part.billions * thickness;
      const middle = (bottom + base) / 2;
      const old = part.age === 3;
      const lines = wrap(part.label, (budget && middle + 36 > budgetTop ? x2 : W) - width - 28, old ? 6.9 : 6.6);
      return (
        <g key={part.label || 'all'}>
          {sheets(part.billions, 6, bottom, width, thickness, part.age === null ? 'var(--kit-age-none)' : `var(--kit-age-${part.age})`, 'var(--kit-age-edge)', part.billions)}
          {words && part.label && bottom - base > Math.max(34, lines.length * 15 + 20) && <>
            <path d={`M${width + 14} ${(bottom - 3).toFixed(1)}h7V${(base + 3).toFixed(1)}h-7`} fill='none' strokeWidth='1.3' style={{ stroke: ink }} />
            <Words x={width + 30} y={middle + 1} size={old ? 24 : 19} tone={old ? 'var(--kit-red-text)' : ink} anchor='start' display weight={600}>{part.text}</Words>
            {lines.map((line, i) => (
              <Words key={line} x={width + 30} y={middle + 17 + i * 15} size={13} tone={old ? ink : muted} anchor='start' weight={old ? 600 : 400}>{line}</Words>
            ))}
          </>}
        </g>
      );
    });
    const width2 = W * (narrow ? 0.307 : 0.2625);
    const middleOf = (x: number, text: string, letter: number) => within(x, text, letter, W);
    const caption = narrow ? 13 : 15;
    return { width: W, height: H + 30, body: <>
      {drawn}
      {words && <>
        <Words x={middleOf(6 + width / 2, bills.text, amount * 0.43)} y={base - 12} size={amount} tone='var(--kit-red-text)' display>{bills.text}</Words>
        <Words x={middleOf(6 + width / 2, bills.caption, caption * 0.53)} y={H + 22} size={caption} tone={ink}>{bills.caption}</Words>
      </>}
      {budget && <>
        {sheets(budget.billions, x2, H, width2, thickness, ...NOTES, 3)}
        {words && <>
          <Words x={middleOf(x2 + width2 / 2, budget.text, amount * 0.43)} y={H - budget.billions * thickness - 12} size={amount} tone='var(--kit-green-text)' display>{budget.text}</Words>
          <Words x={middleOf(x2 + width2 / 2, budget.caption, caption * 0.53)} y={H + 22} size={caption} tone={ink}>{budget.caption}</Words>
        </>}
      </>}
      <path d={`M0 ${H + 1}H${W}`} strokeWidth='2' style={{ stroke: ink }} />
    </> };
  }} />;
}

/** Money meant for building. One block is one shilling of 100. */
export function Building({ percent, label, tone = 'green', maxWidth = 370 }: {
  /** 0 to 100, blocks built */
  percent: number; label: string; tone?: 'green' | 'amber' | 'red'; maxWidth?: number;
}) {
  const [BW, BH, X0, TOP] = [27, 21, 12, 58];
  const H = TOP + 10 * BH;
  const built = Math.round(Math.min(100, Math.max(0, percent)));
  const mast = X0 + 10 * BW + 26;
  const hook = X0 + 4.4 * BW;
  const load = Math.max(40, H - (Math.floor(built / 10) + 1) * BH - 24);
  const lattice: string[] = [];
  for (let y = 34; y < H - 12; y += 14) lattice.push(`M${mast - 6} ${y}l12 14M${mast + 6} ${y}l-12 14`);
  const ink = 'rgb(var(--c-neutral-text))';
  return (
    <div role='img' aria-label={label} className={styles.picture} style={{ maxWidth }}>
      <svg viewBox={`0 0 ${mast + 50} ${H + 4}`} aria-hidden='true' focusable='false'>
        {Array.from({ length: 100 }, (_, k) => {
          const x = X0 + (k % 10) * BW;
          const y = H - (Math.floor(k / 10) + 1) * BH;
          return k < built ? (
            <g key={k}>
              <rect x={x + 0.7} y={y + 0.7} width={BW - 1.4} height={BH - 1.4} style={{ fill: TONES[tone].fill }} />
              <rect x={(x + BW * 0.3).toFixed(1)} y={(y + BH * 0.26).toFixed(1)} width={(BW * 0.4).toFixed(1)} height={(BH * 0.46).toFixed(1)} fill='#f0d9a2' />
            </g>
          ) : <rect key={k} x={x + 1.5} y={y + 1.5} width={BW - 3} height={BH - 3} fill='none' strokeDasharray='3 3' style={{ stroke: 'var(--kit-dash)' }} />;
        })}
        <g fill='none' strokeWidth='1.6' style={{ stroke: ink }}>
          <path d={`M${mast - 6} 30V${H}M${mast + 6} 30V${H}`} />
          <path d={lattice.join('')} strokeWidth='.9' />
          <path d={`M${(hook - 40).toFixed(0)} 26H${mast + 44}M${mast} 8L${(hook - 20).toFixed(0)} 26M${mast} 8L${mast + 40} 26M${mast} 8V30M${hook.toFixed(1)} 26V${load}`} />
        </g>
        <rect x={(hook - 9).toFixed(1)} y={load} width='18' height='12' style={{ fill: 'var(--kit-amber)', stroke: ink }} />
        <rect x={mast + 28} y='24' width='16' height='13' style={{ fill: ink }} />
        <path d={`M0 ${H + 1}H${mast + 50}`} strokeWidth='2.4' style={{ stroke: ink }} />
      </svg>
    </div>
  );
}

/** Money the auditor could not trace on paper. `share` draws two of them to one scale, 0 to 1. */
export function DashedNote({ amount, note, icon, align = 'center', share }: {
  amount: string; note?: string; icon?: ReactNode; align?: 'center' | 'start'; share?: number;
}) {
  const beside = share !== undefined && share < 0.35;
  const words = <span className={styles.dashedWords}><b>{amount}</b>{note && <span>{note}</span>}</span>;
  const style = share === undefined ? undefined : { '--kit-share': `${Math.max(3, Math.min(1, share) * 100).toFixed(1)}%` } as CSSProperties;
  return (
    <div className={`${styles.dashed} ${align === 'start' ? styles.dashedStart : ''}`} style={style}>
      <div className={styles.dashedNote}>{icon && <span className={styles.dashedIcon} aria-hidden='true'>{icon}</span>}{!beside && words}</div>
      {beside && words}
    </div>
  );
}

export interface BlockGroup {
  name: string;
  text: string;
  tone: 'teal' | 'gold';
  items: readonly { name: string; value: number; text: string }[];
}

function wrap(words: string, width: number, letter = 7.3) {
  const lines: string[] = [];
  for (const word of words.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last.length + 1 + word.length) * letter <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

const BLOCK_VIEWS: readonly { name: string; width: number; tall: number; stacked: boolean; words?: boolean }[] = [
  { name: 'bare', width: 200, tall: 240, stacked: true, words: false },
  { name: 'tiny', width: 258, tall: 620, stacked: true },
  { name: 'phone', width: 326, tall: 620, stacked: true },
  { name: 'small', width: 516, tall: 520, stacked: true },
  { name: 'middle', width: 816, tall: 282, stacked: false },
  { name: 'wide', width: 1152, tall: 282, stacked: false },
];

/** Who Kenya owes, sized by amount. Teal is at home, gold is abroad. Blocks too small for words are listed under it. */
export function Blocks({ groups, label }: { groups: readonly BlockGroup[]; label: string }) {
  const sum = (group: BlockGroup) => group.items.reduce((total, item) => total + Math.max(0, item.value), 0);
  const shown = groups.filter(group => sum(group) > 0);
  const all = shown.reduce((total, group) => total + sum(group), 0);
  const draw = (group: BlockGroup, W: number, H: number, words: boolean) => {
    const missed: BlockGroup['items'][number][] = [];
    const body = squarify(group.items, 0, 0, W, H).map(({ item, x, y, width, height }) => {
      const big = width > 190 && height > 110 ? 34 : width > 120 && height > 80 ? 26 : 20;
      const pad = width < 104 ? 9 : 13;
      const lines = wrap(item.name, width - 2 * pad + 4);
      const fits = words && Math.max(item.text.length * big * 0.45, ...lines.map(line => line.length * 7.3)) <= width - pad
        && 12 + big + 6 + lines.length * 17 <= height;
      if (!fits) missed.push(item);
      const { fill, on } = TONES[group.tone];
      return (
        <g key={item.name} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
          <rect x='1' y='1' width={Math.max(1, width - 2).toFixed(1)} height={Math.max(1, height - 2).toFixed(1)} rx='2' style={{ fill }} />
          <svg x='1' y='1' width={Math.max(1, width - 2).toFixed(1)} height={Math.max(1, height - 2).toFixed(1)}><Waves width={width} height={height} strength={0.13} /></svg>
          {fits && <>
            <Words x={pad} y={12 + big * 0.78} size={big} tone={on} anchor='start' display weight={600}>{item.text}</Words>
            {lines.map((line, i) => <Words key={line + i} x={pad} y={12 + big + 13 + i * 17} size={14} tone={on} anchor='start'>{line}</Words>)}
          </>}
        </g>
      );
    });
    return { body, missed };
  };
  const view = ({ name, width, tall, stacked, words = true }: typeof BLOCK_VIEWS[number]) => (
    <div key={name} className={styles.blocksView} data-view={name} aria-hidden='true'>
      <div className={styles.blocks} style={stacked ? undefined : { gridTemplateColumns: shown.map(group => `minmax(0, ${(sum(group) / all).toFixed(4)}fr)`).join(' ') }}>
        {shown.map(group => {
          const share = sum(group) / all;
          const W = stacked ? width : Math.round(width * share);
          const H = stacked ? Math.max(120, Math.round(tall * share)) : tall;
          const { body, missed } = draw(group, W, H, words);
          return (
            <div key={group.name}>
              <p className={styles.blocksHead}><Swatch tone={group.tone} />{group.name}<b>{group.text}</b></p>
              <div className={styles.picture}><svg viewBox={`0 0 ${W} ${H}`} focusable='false'>{body}</svg></div>
              {missed.length > 0 && <ul className={styles.blocksMissed}>{missed.map(item => <li key={item.name}>{item.name} <b>{item.text}</b></li>)}</ul>}
            </div>
          );
        })}
      </div>
    </div>
  );
  return (
    <div className={styles.blocksFit}>
      {BLOCK_VIEWS.map(view)}
      {/* The table sits in a hidden box, because a table ignores a width and would push a phone's page sideways. */}
      <div className='sr-only'>
        <table>
          <caption>{label}</caption>
          <tbody>{shown.flatMap(group => [
            <tr key={group.name}><th scope='row'>{group.name}</th><td>{group.text}</td></tr>,
            ...group.items.map(item => <tr key={`${group.name}-${item.name}`}><th scope='row'>{item.name}</th><td>{item.text}</td></tr>),
          ])}</tbody>
        </table>
      </div>
    </div>
  );
}

/** Rows of small notes. One note is `each`. The part not spent is an empty outline. */
export function SmallNotes({ value, each, unspent = 0, tone = 'green', perRow = 16, label, noteWidth = 26, noteHeight = 16 }: {
  value: number; each: number; unspent?: number; tone?: Tone; perRow?: number; label: string; noteWidth?: number; noteHeight?: number;
}) {
  const [w, h, gap] = [noteWidth, noteHeight, 4];
  const count = each > 0 ? Math.max(0, value) / each : 0;
  const full = count - Math.max(0, unspent) / (each || 1);
  const rows = Math.max(1, Math.ceil(Math.ceil(count) / perRow));
  const W = perRow * (w + gap) - gap;
  return (
    <div role='img' aria-label={label} className={styles.picture} style={{ maxWidth: W }}>
      <svg viewBox={`0 0 ${W} ${rows * (h + gap) - gap}`} aria-hidden='true' focusable='false'>
        {Array.from({ length: Math.ceil(count) }, (_, i) => {
          const [x, y] = [(i % perRow) * (w + gap), Math.floor(i / perRow) * (h + gap)];
          const width = w * Math.min(1, count - i);
          const spent = Math.max(0, Math.min(1, full - i)) * w;
          return (
            <g key={i}>
              {spent < width && <rect x={x + 0.75} y={y + 0.75} width={Math.max(1, width - 1.5).toFixed(1)} height={h - 1.5} rx='1.5' fill='none' strokeWidth='1.2' strokeDasharray='2.5 2' style={{ stroke: 'var(--kit-dash)' }} />}
              {spent > 0 && <rect x={x} y={y} width={Math.min(spent, width).toFixed(1)} height={h} rx='2' style={{ fill: TONES[tone].fill }} />}
              {spent >= w - 0.1 && <circle cx={x + w / 2} cy={y + h / 2} r={(h * 0.24).toFixed(1)} fill='none' stroke='#fff' strokeOpacity='.7' />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** One note with slightly round corners, as a path, so a pile of them is one shape. */
function note(x: number, y: number, width: number, height: number) {
  const r = Math.min(1.2, height / 2, width / 2);
  const corner = (dx: number, dy: number) => `a${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${dx.toFixed(1)} ${dy.toFixed(1)}`;
  const [across, down] = [(width - 2 * r).toFixed(1), (height - 2 * r).toFixed(1)];
  return `M${(x + r).toFixed(1)} ${y.toFixed(1)}h${across}${corner(r, r)}v${down}${corner(-r, r)}h-${across}${corner(-r, -r)}v-${down}${corner(r, -r)}z`;
}

/** Standing piles of notes, one pile for each year. One note is `each`. */
export function NoteStacks({ data, each, label, tone = 'teal', height = 200 }: {
  data: readonly { year: string; value: number; text?: string; /** A year the page talks about, drawn darker */ strong?: boolean }[]; each: number; label: string; tone?: Tone; height?: number;
}) {
  const most = Math.max(1, ...data.map(point => point.value / each));
  return <Picture label={label} wide={{ width: 1140, height }} phone={{ width: 326, height }} draw={({ width: W, height: H, small, words }) => {
    const column = W / Math.max(1, data.length);
    const width = column * (small ? 0.74 : 0.66);
    const tall = (H - 34) / Math.ceil(most);
    // Two figures of each year on a phone, all four elsewhere. A year with no room is left out.
    const every = small ? Math.ceil(Math.max(data.length / 7, 24 / column)) : Math.ceil(36 / column);
    const letter = 8.8;
    const allFit = !small && data.every(point => (point.text?.length ?? 0) * letter + 4 <= column);
    const ink = 'rgb(var(--c-neutral-text))';
    return { width: W, height: H + 26, body: <>
      {data.map((point, i) => {
        const count = point.value > 0 ? Math.max(1, Math.round(point.value / each)) : 0;
        const x = i * column + (column - width) / 2;
        return (
          <g key={point.year}>
            {count > 0 && <path d={Array.from({ length: count }, (_, j) => note(
              x + Math.sin(j * 2.3 + i) * (small ? 0.8 : 1.8), H - (j + 1) * tall, Math.max(2, width), Math.max(0.8, tall - 1.4))).join('')}
              style={{ fill: point.strong ? `color-mix(in srgb, ${TONES[tone].fill} 72%, var(--kit-strong))` : TONES[tone].fill }} />}
            {words && point.text && (allFit || point.strong) && <Words x={within(i * column + column / 2, point.text, letter, W)} y={H - count * tall - 8} size={15} tone={ink}>{point.text}</Words>}
            {words && i % every === 0 && <Words x={i * column + column / 2} y={H + 20} size={13} weight={point.strong ? 600 : 400}
              tone={point.strong ? ink : 'rgb(var(--c-neutral-muted))'}>{small ? point.year.slice(-2) : point.year}</Words>}
          </g>
        );
      })}
      <path d={`M0 ${H + 1}H${W}`} strokeWidth='1.5' style={{ stroke: ink }} />
    </> };
  }} />;
}

/** The small colored square used in keys and lists. */
export function Swatch({ tone, dashed = false }: { tone?: Tone; dashed?: boolean }) {
  return <i aria-hidden='true' className={`${styles.swatch} ${dashed ? styles.swatchDashed : ''}`} style={tone && !dashed ? { background: TONES[tone].fill } : undefined} />;
}
