import { Fragment } from 'react';
import type { BuildingPicture } from '@/data/pages/buildings';
import styles from './audits.module.css';

/** Our own drawings, not photos. Only what the auditor described is in them. Colors come from the stylesheet. */
const GROUND = 268;
/** Weeds, always the same height, so the server and the browser draw the same picture. */
const HEIGHTS = [16, 21, 14, 19, 24, 15, 20, 17, 23, 13, 18];

function Bays({ x, y, count, width, height, built, dark = false }: { x: number; y: number; count: number; width: number; height: number; built: number; dark?: boolean }) {
  return <>{Array.from({ length: count }, (_, i) => {
    const at = x + i * width;
    return i < built
      ? <Fragment key={i}>
        <rect x={at} y={y} width={width + 0.5} height={height} className={styles.wall} />
        <rect x={at + width * 0.24} y={y + height * 0.24} width={width * 0.52} height={height * 0.44} className={dark ? styles.windowDark : styles.window} />
        <path d={`M${at + width * 0.5} ${y + height * 0.24}v${(height * 0.44).toFixed(1)}`} className={styles.pane} />
      </Fragment>
      : <rect key={i} x={at + 1.5} y={y + 1.5} width={width - 3} height={height - 3} className={styles.missing} />;
  })}</>;
}

function Scaffold({ x, from, to, width, bays }: { x: number; from: number; to: number; width: number; bays: number }) {
  const step = width / bays;
  const posts = Array.from({ length: bays + 1 }, (_, i) => `M${(x + i * step).toFixed(0)} ${from}V${to}`);
  const rails: string[] = [];
  for (let y = from + 12; y < to; y += 34) rails.push(`M${x - 4} ${y}H${x + width + 4}`);
  const braces = Array.from({ length: bays }, (_, i) => `M${(x + i * step).toFixed(0)} ${to}L${(x + (i + 1) * step).toFixed(0)} ${to - 34}`);
  return <path d={[...posts, ...rails, ...braces].join('')} className={styles.scaffold} />;
}

const Weeds = ({ at, tall = 0 }: { at: readonly number[]; tall?: number }) => (
  <path className={styles.weeds} d={at.map((x, i) => {
    const h = HEIGHTS[i % HEIGHTS.length] + tall;
    return `M${x} ${GROUND}q-3 -10 -7 -${h}M${x} ${GROUND}q1 -12 4 -${h + 3}`;
  }).join('')} />
);

const Cross = ({ x, y, size }: { x: number; y: number; size: number }) => {
  const arm = size * 0.24, long = size * 0.7, side = (size - long) / 2, middle = (size - arm) / 2;
  return <>
    <rect x={x} y={y} width={size} height={size} rx='3' className={styles.board} />
    <path d={`M${x + middle} ${y + side}h${arm}v${long}h-${arm}zM${x + side} ${y + middle}h${long}v${arm}h-${long}z`} className={styles.cross} />
  </>;
};

const Sign = ({ above, date }: { above: string; date: string }) => <>
  <path d='M17 228h5v40h-5zM82 228h5v40h-5z' className={styles.wood} />
  <rect x='1' y='172' width='104' height='60' rx='3' className={styles.board} strokeWidth='2' />
  <text x='53' y='195' className={styles.signAbove}>{above}</text>
  <text x='53' y='220' className={styles.signDate}>{date}</text>
</>;

function Hospital() {
  return <>
    {[9, 9, 3].map((built, floor) => <Fragment key={floor}>
      <Bays x={116} y={GROUND - 58 * (floor + 1)} count={9} width={38} height={58} built={built} />
      {built === 9 && <rect x='112' y={GROUND - 58 * (floor + 1) - 3} width='350' height='6' className={styles.ledge} />}
    </Fragment>)}
    <rect x='224' y='220' width='60' height='48' className={styles.ledge} />
    <path d='M232 228h21v40h-21zM255 228h21v40h-21z' className={styles.door} />
    <rect x='214' y='210' width='80' height='11' className={styles.green} />
    <Cross x={150} y={110} size={34} />
    <Scaffold x={236} from={84} to={266} width={224} bays={5} />
  </>;
}

function House() {
  return <>
    <Bays x={150} y={192} count={6} width={46} height={76} built={6} />
    <rect x='146' y='188' width='284' height='7' className={styles.ledge} />
    <rect x='262' y='206' width='40' height='62' className={styles.wood} /><circle cx='294' cy='238' r='2.5' className={styles.knob} />
    <Bays x={150} y={118} count={6} width={46} height={70} built={1} />
    <path d='M136 116L288 42L440 116Z' className={styles.missing} />
    {[184, 236, 288, 340, 392].map(x => (
      <Fragment key={x}><path d={`M${x} 116V${(116 - 74 * (1 - Math.abs(x - 288) / 152)).toFixed(0)}`} className={styles.beam} /><path d={`M${x - 3} ${108 - (x % 11)}l7 5`} className={styles.rot} /></Fragment>
    ))}
    <path d='M150 116H426' className={styles.beam} />
    <Weeds at={[120, 134, 166, 214, 330, 362, 408, 440, 456]} />
  </>;
}

function Offices() {
  return <>
    {[1, 2, 3, 4].map(floor => <Fragment key={floor}>
      <Bays x={136} y={GROUND - 52 * floor} count={8} width={38} height={52} built={8} dark />
      <rect x='132' y={GROUND - 52 * floor - 3} width='312' height='6' className={styles.ledge} />
    </Fragment>)}
    <rect x='128' y='48' width='320' height='13' className={styles.green} />
    <rect x='256' y='222' width='64' height='46' className={styles.door} /><path d='M288 222V268' className={styles.pane} />
    {[140, 184, 228].map(x => <rect key={x} x={x} y='22' width='34' height='24' className={styles.missing} />)}
    <Scaffold x={364} from={62} to={266} width={80} bays={2} />
  </>;
}

function Empty({ closed }: { closed: string }) {
  return <>
    {[1, 2].map(floor => <Fragment key={floor}>
      <Bays x={124} y={GROUND - 62 * floor} count={9} width={37} height={62} built={9} dark />
      <rect x='120' y={GROUND - 62 * floor - 3} width='341' height='6' className={styles.ledge} />
    </Fragment>)}
    <rect x='112' y='127' width='357' height='15' className={styles.roof} />
    <rect x='258' y='214' width='66' height='54' className={styles.door} />
    <rect x='248' y='224' width='86' height='27' rx='2' className={styles.board} /><text x='291' y='243' className={styles.closed}>{closed}</text>
    <Cross x={150} y={156} size={32} />
    {([[196, 92, 1], [250, 60, 1.3], [338, 78, 1.1], [400, 50, 0.9], [300, 104, 0.8]] as const).map(([x, y, size]) => (
      <path key={x} transform={`translate(${x} ${y}) scale(${size})`} className={styles.bat} d='M0 0q-6 -9 -20 -7q5 4 4 10q7 -3 11 3l5 -2l5 2q4 -6 11 -3q-1 -6 4 -10q-14 -2 -20 7l-2 -4l-0 3z' />
    ))}
    <Weeds at={[122, 140, 176, 212, 240, 340, 372, 398, 430, 452, 466]} tall={6} />
  </>;
}

const DRAWINGS: Record<BuildingPicture, { top: number; due: string; says: string; label?: { text: string; x: number; y: number; start?: boolean } }> = {
  hospital: { top: 50, due: 'Sept 2020', label: { text: 'Still to build', x: 348, y: 74 }, says: 'A three-storey hospital. The top floor is mostly missing, with scaffolding still up.' },
  house: { top: 6, due: 'Sept 2022', label: { text: 'The wood is rotting', x: 300, y: 30 }, says: 'A two-storey house a little over half built, with bare timber on top.' },
  offices: { top: 10, due: '2017', label: { text: 'No air conditioning in 2024', x: 274, y: 38, start: true }, says: 'A four-storey office block with dark windows, scaffolding, and no air conditioning.' },
  empty: { top: 30, due: 'Feb 2021', says: 'A finished hospital, not open, with weeds around it and bats overhead.' },
};

export default function BuildingDrawing({ picture, due, say }: { picture: BuildingPicture; due: string; say: (text: string) => string }) {
  const { top, due: date, says, label } = DRAWINGS[picture];
  return (
    <svg viewBox={`0 ${top} 480 ${274 - top}`} role='img' aria-label={say(says)} className={styles.drawing}>
      {picture === 'hospital' ? <Hospital /> : picture === 'house' ? <House /> : picture === 'offices' ? <Offices /> : <Empty closed={say('NOT OPEN')} />}
      {label && <text x={label.x} y={label.y} className={styles.drawingWords} textAnchor={label.start ? 'start' : 'middle'}>{say(label.text)}</text>}
      <Sign above={due} date={say(date)} />
      <path d={`M0 ${GROUND + 1}H480`} className={styles.ground} />
    </svg>
  );
}
