'use client';

import { Fragment, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { getCountyRegion, type CountyRegion } from '@/lib/counties/regions';
import { COUNTY_SHAPES, MAP_SIZE, type CountyShape } from './countyShapes';
import styles from './CountyMap.module.css';
import { useKitWords } from './useKitWords';

/**
 * What a color on the map means. `green1` to `green4` go from less to more, for
 * a figure that is not good or bad. Red is for what is wrong or far off.
 */
export const MAP_TONES = ['red', 'amberDark', 'amber', 'amberPale', 'sand', 'clean', 'green1', 'green2', 'green3', 'green4', 'greenPale', 'greenMid', 'none'] as const;
export type MapTone = typeof MAP_TONES[number];

export interface MapCounty {
  /** The county's id in every contract, such as `tana-river` */
  id: string;
  tone: MapTone;
  /** Heard after the county's name: "Accounts are wrong. 28 serious findings since 2020/21." */
  says: string;
}

export interface CountyMapProps {
  /** What the map shows, for a screen reader: "The Auditor-General’s verdict on each county, 2024/25" */
  label: string;
  counties: readonly MapCounty[];
  chosen?: string | null;
  onChoose: (id: string) => void;
  legend: readonly { tone: MapTone; label: string; value?: string }[];
  /** Fills the map with this region. The other counties fade, and can still be chosen. */
  region?: CountyRegion | null;
  /** How wide the country may be drawn. 405 on Counties, 520 on Home. */
  maxWidth?: number;
}

/** The names on the drawing. In a region, every name that fits is written. */
const NAMED = new Set([
  'turkana', 'marsabit', 'mandera', 'wajir', 'west-pokot', 'samburu', 'isiolo', 'baringo', 'laikipia', 'meru', 'garissa', 'narok', 'kitui',
  'tana-river', 'kajiado', 'taita-taveta', 'kilifi', 'kwale', 'lamu',
]);

/** Widths the stylesheet has a rule for. A name shows from the first one where it fits at 13px. */
const NAME_WIDTHS = [240, 280, 320, 360, 400, 440, 480, 520];
const LETTER = 7.3;
/** How far a name may run over its county's edge, both sides together. */
const RUN_OVER = 16;

/** Smaller than this across, a county gets a bigger spot to tap. */
const SMALL = 30;

const NEIGHBORS = [
  { word: 'southSudan', x: -1, y: 3.4, side: 'middle' }, { word: 'ethiopia', x: 61, y: 7, side: 'middle' }, { word: 'somalia', x: 91, y: 45, side: 'start' },
  { word: 'uganda', x: 9, y: 25.5, side: 'end' }, { word: 'tanzania', x: 34, y: 84, side: 'end' }, { word: 'indianOcean', x: 81, y: 95, side: 'start' },
] as const;

interface View { x: number; y: number; width: number; height: number }
const WHOLE: View = { x: -2, y: -2, width: MAP_SIZE.width + 4, height: MAP_SIZE.height + 4 };

function viewOf(region: CountyRegion | null | undefined): View {
  if (!region) return WHOLE;
  const boxes = COUNTY_SHAPES.filter(county => getCountyRegion(county.name) === region).map(county => county.box);
  const [left, top] = [Math.min(...boxes.map(box => box[0])), Math.min(...boxes.map(box => box[1]))];
  const [right, bottom] = [Math.max(...boxes.map(box => box[2])), Math.max(...boxes.map(box => box[3]))];
  // The same shape as the whole map, so nothing on the page moves.
  const width = Math.min(WHOLE.width, Math.max(90, (right - left) * 1.12, ((bottom - top) * 1.12 * WHOLE.width) / WHOLE.height));
  const height = (width * WHOLE.height) / WHOLE.width;
  return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
}

/** Where a name goes, and the narrowest map it fits on. Null when it doesn't fit on any. */
function nameOn(county: CountyShape, view: View) {
  const words = county.name.split(' ');
  const needs = (longest: number, [, , room, half]: CountyShape['one'], high: number) =>
    Math.max((longest * LETTER - RUN_OVER) / Math.max(1, room), high / half) * view.width;
  const ways = [{ lines: [county.name], at: county.one, from: needs(county.name.length, county.one, 4) }];
  if (words.length === 2) ways.push({ lines: words, at: county.two, from: needs(Math.max(...words.map(word => word.length)), county.two, 10) });
  const way = ways.sort((a, b) => a.from - b.from)[0];
  // Below 320 the map is on a phone or in a small space, and has no names.
  const from = NAME_WIDTHS.find(width => width >= Math.max(way.from, view === WHOLE ? 360 : 0));
  return from === undefined ? null : { id: county.id, lines: way.lines, x: way.at[0], y: way.at[1], from };
}

const percent = (part: number, whole: number) => `${((part / whole) * 100).toFixed(2)}%`;
const STEPS: Record<string, readonly [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** The nearest county that way. One that is more to the side counts as further. */
export function countyBeside(id: string, key: string): string {
  const [dx, dy] = STEPS[key];
  const from = COUNTY_SHAPES.find(county => county.id === id)!.middle;
  let best = { id, cost: Infinity };
  for (const county of COUNTY_SHAPES) {
    const [x, y] = [county.middle[0] - from[0], county.middle[1] - from[1]];
    const ahead = x * dx + y * dy;
    const aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (county.id === id || ahead <= 0 || aside > ahead * 1.6) continue;
    const cost = ahead + aside * 1.5;
    if (cost < best.cost) best = { id: county.id, cost };
  }
  return best.id;
}

/** Kenya’s 47 counties. Used by Home and Counties. */
export default function CountyMap({ label, counties, chosen, onChoose, legend, region, maxWidth = 520 }: CountyMapProps) {
  const word = useKitWords();
  const hint = useId();
  const shapes = useRef(new Map<string, SVGPathElement>());
  const [stop, setStop] = useState<string | null>(null);
  const [ringed, setRinged] = useState<string | null>(null);
  const told = useMemo(() => new Map(counties.map(county => [county.id, county])), [counties]);
  const view = useMemo(() => viewOf(region), [region]);
  const inRegion = (county: CountyShape) => !region || getCountyRegion(county.name) === region;
  const names = useMemo(() => COUNTY_SHAPES
    .filter(county => region ? getCountyRegion(county.name) === region : NAMED.has(county.id) && county.id !== 'lamu')
    .map(county => nameOn(county, view)).filter(name => name !== null), [region, view]);
  const small = useMemo(() => COUNTY_SHAPES.map(county => ({ county, across: Math.min(county.box[2] - county.box[0], county.box[3] - county.box[1]) * (WHOLE.width / view.width) }))
    .filter(({ across }) => across < SMALL).sort((a, b) => b.across - a.across)
    // Where counties crowd together, a spot stops short of the next county's middle.
    .map(({ county }) => ({ county, spot: Math.min(24, Math.min(...COUNTY_SHAPES.filter(other => other !== county)
      .map(other => Math.hypot(other.middle[0] - county.middle[0], other.middle[1] - county.middle[1]))) * (WHOLE.width / view.width)) })), [view]);
  // One stop for the Tab key. The arrow keys go from county to county.
  const tabStop = stop ?? chosen ?? 'nairobi';
  const lamu = COUNTY_SHAPES.find(county => county.id === 'lamu')!;
  const shapeOf = (id: string | null | undefined) => COUNTY_SHAPES.find(county => county.id === id)?.shape;

  function choose(id: string) { setStop(id); onChoose(id); }
  function onKeyDown(event: KeyboardEvent, id: string) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) choose(id);
      return;
    }
    const to = event.key in STEPS ? countyBeside(id, event.key)
      : event.key === 'Home' ? COUNTY_SHAPES[0].id : event.key === 'End' ? COUNTY_SHAPES[COUNTY_SHAPES.length - 1].id : null;
    if (!to) return;
    event.preventDefault();
    setStop(to);
    shapes.current.get(to)?.focus();
  }

  return (
    <div className={styles.map}>
      <p id={hint} className='sr-only'>{word('mapKeys')}</p>
      <div className={styles.land} style={{ maxWidth }}>
        <svg viewBox={`${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.width.toFixed(1)} ${view.height.toFixed(1)}`} role='group' aria-label={label} aria-describedby={hint}>
          {/* A chosen region is drawn last, with the same heavy edge as the country. */}
          {[COUNTY_SHAPES.filter(county => !inRegion(county)), COUNTY_SHAPES.filter(inRegion)].map((drawn, front) => <Fragment key={front}>
          <g className={styles.coast} data-faded={front || !region ? undefined : ''} aria-hidden='true'>{drawn.map(county => <path key={county.id} d={county.shape} />)}</g>
          {drawn.map(county => {
            const data = told.get(county.id);
            return (
              <path key={county.id} d={county.shape} data-county={county.id} data-tone={data?.tone ?? 'none'} data-faded={inRegion(county) ? undefined : ''}
                ref={node => { if (node) shapes.current.set(county.id, node); else shapes.current.delete(county.id); }}
                role='button' aria-label={`${county.name}. ${data?.says ?? word('noFigure')}`} aria-pressed={chosen === county.id}
                tabIndex={tabStop === county.id ? 0 : -1} className={styles.county} onClick={() => choose(county.id)} onKeyDown={event => onKeyDown(event, county.id)}
                onFocus={event => { setStop(county.id); setRinged(event.currentTarget.matches(':focus-visible') ? county.id : null); }} onBlur={() => setRinged(null)} />
            );
          })}
          </Fragment>)}
          {/* A finger needs 24px. The smallest counties take it from their bigger neighbors, where there is room. The smallest of all is last, on top. */}
          <g aria-hidden='true' className={styles.spots}>
            {small.map(({ county, spot }) => (
              <g key={county.id} data-spot={county.id} onClick={() => { shapes.current.get(county.id)?.focus({ preventScroll: true }); choose(county.id); }}>
                <path d={`M${county.middle[0]} ${county.middle[1]}h.01`} className={styles.spot} strokeWidth={spot.toFixed(1)} /><path d={county.shape} className={styles.over} />
              </g>
            ))}
          </g>
          <g aria-hidden='true' className={styles.rings}>
            {shapeOf(chosen) && <><path d={shapeOf(chosen)} className={styles.halo} /><path d={shapeOf(chosen)} className={styles.ring} /></>}
            {shapeOf(ringed) && <><path d={shapeOf(ringed)} className={styles.halo} /><path d={shapeOf(ringed)} className={styles.focus} /></>}
          </g>
        </svg>
        <div className={styles.names} aria-hidden='true'>
          {names.map(name => (
            <span key={name.id} data-from={name.from} data-tone={told.get(name.id)?.tone ?? 'none'}
              style={{ left: percent(name.x - view.x, view.width), top: percent(name.y - view.y, view.height) }}>
              {name.lines.map(line => <span key={line}>{line}</span>)}
            </span>
          ))}
          {!region && <>
            <span className={styles.lamu} style={{ left: percent(lamu.box[2] - 8, view.width), top: percent(lamu.middle[1] + 6, view.height) }}>{lamu.name}</span>
            {NEIGHBORS.map(({ word: name, x, y, side }) => (
              <span key={name} className={styles.neighbor} data-side={side} style={{ left: `${x}%`, top: `${y}%` }}>{word(name)}</span>
            ))}
          </>}
        </div>
      </div>
      <ul className={styles.legend}>
        {legend.map(item => <li key={item.label}><i aria-hidden='true' data-tone={item.tone} />{item.label}{item.value && <b>{item.value}</b>}</li>)}
      </ul>
    </div>
  );
}
