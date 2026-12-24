import { useId, type ReactNode } from 'react';
import { piecePath, wavePath } from '@/components/kit/geometry';
import { TONES, type Tone } from '@/components/kit/tones';
import styles from './FollowTheMoney.module.css';

/** One 100-shilling note, three times: whole, torn at what was spent, and only the piece that was left. */
const [WIDTH, HEIGHT] = [240, 92];
const useArtId = () => `step${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

const Art = ({ label, children }: { label: string; children: ReactNode }) => (
  <svg viewBox={`0 0 ${WIDTH + 13} ${HEIGHT + 14}`} role='img' aria-label={label} className={styles.stepNote}><g transform='translate(2 4)'>{children}</g></svg>
);
const Figure = ({ x, size = 46, tone, children }: { x: number; size?: number; tone: Tone; children: number }) => (
  <text x={x.toFixed(1)} y={(HEIGHT / 2 + size * 0.35).toFixed(1)} textAnchor='middle' className={styles.svgFigure} style={{ fontSize: `${size.toFixed(1)}px`, fill: TONES[tone].on }}>{children}</text>
);
/** The printed side of a note, cut to a shape. */
function Printed({ shape, tone, frame = true, children }: { shape: string; tone: Tone; frame?: boolean; children?: ReactNode }) {
  const id = useArtId();
  return <>
    <clipPath id={id}><path d={shape} /></clipPath>
    <g clipPath={`url(#${id})`}>
      <rect x='-6' width={WIDTH + 12} height={HEIGHT} style={{ fill: TONES[tone].fill }} />
      <path d={wavePath(WIDTH, HEIGHT)} fill='none' stroke='#fff' strokeOpacity='.16' />
      {children}
      {frame && <rect x='6.5' y='6.5' width={WIDTH - 13} height={HEIGHT - 13} rx='3' fill='none' stroke='#fff' strokeOpacity='.5' />}
    </g>
  </>;
}

export const WholeNote = ({ label }: { label: string }) => (
  <Art label={label}>
    <Printed shape={`M0 0H${WIDTH}V${HEIGHT}H0Z`} tone='green'>
      <g fill='none' stroke='#fff' strokeOpacity='.4'>
        {Array.from({ length: 12 }, (_, i) => <ellipse key={i} cx='196' cy='46' rx='30' ry='10.2' transform={`rotate(${i * 15} 196 46)`} />)}
        <circle cx='196' cy='46' r='11' style={{ fill: TONES.green.fill }} />
      </g>
    </Printed>
    <Figure x={WIDTH / 2} tone='green'>{100}</Figure>
  </Art>
);

export function SpentNote({ percent, label }: { percent: number; label: string }) {
  const tear = (WIDTH * Math.min(100, percent)) / 100;
  // Too little was spent for the figure to fit on it, so it goes beside the tear.
  const few = percent < 25;
  return (
    <Art label={label}>
      <path d={piecePath(tear, WIDTH, HEIGHT, 1, null)} transform={`translate(8 2) rotate(1.6 ${tear.toFixed(1)} ${HEIGHT})`} style={{ fill: TONES.left.fill }} />
      <Printed shape={piecePath(0, tear, HEIGHT, null, 1)} tone='green' />
      <Figure x={few ? tear + 46 : tear / 2} tone={few ? 'left' : 'green'}>{Math.round(percent)}</Figure>
    </Art>
  );
}

/** `soFar` is for part of a year, when nothing has gone wrong yet. */
export function LeftNote({ percent, soFar, label }: { percent: number; soFar: boolean; label: string }) {
  const tear = (WIDTH * Math.min(100, percent)) / 100;
  const tone = soFar ? 'left' : 'red';
  return (
    <Art label={label}>
      <rect x='1.5' y='1.5' width={Math.max(4, tear - 6).toFixed(1)} height={HEIGHT - 3} rx='3' fill='none' strokeWidth='1.6' strokeDasharray='6 5' style={{ stroke: 'var(--kit-dash)' }} />
      <g transform={`translate(6 1) rotate(${soFar ? 1 : 4} ${tear.toFixed(1)} ${HEIGHT})`}>
        <Printed shape={piecePath(tear, WIDTH, HEIGHT, 1, null)} tone={tone} frame={false} />
        <Figure x={(tear + WIDTH) / 2 + 1} size={Math.max(13, Math.min(40, (WIDTH - tear) * 0.8))} tone={tone}>{100 - Math.round(percent)}</Figure>
      </g>
    </Art>
  );
}
