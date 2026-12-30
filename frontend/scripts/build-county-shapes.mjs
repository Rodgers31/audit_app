/**
 * Makes components/kit/countyShapes.ts from public/kenya-counties.topo.json.
 * Run from frontend/: node scripts/build-county-shapes.mjs
 *
 * Neighbors must share one exact border, or two lines show where there is one.
 * So points are put on one grid first, and a point is only dropped when every
 * county that uses it drops it too.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const WIDTH = 360;
const GRID = 5; // steps in one unit
const SMALLEST_BEND = 0.9; // square units
const SMALLEST_ISLAND = 1.5; // square units

const topo = JSON.parse(readFileSync('public/kenya-counties.topo.json', 'utf8'));
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map(arc => {
  let [x, y] = [0, 0];
  return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
});
const all = arcs.flat();
const west = Math.min(...all.map(point => point[0]));
const east = Math.max(...all.map(point => point[0]));
const north = Math.max(...all.map(point => point[1]));
const south = Math.min(...all.map(point => point[1]));
const unit = WIDTH / (east - west);
const height = Math.ceil((north - south) * unit);
const snap = value => Math.round(value * unit * GRID) / GRID;
const place = ([lon, lat]) => `${snap(lon - west)},${snap(north - lat)}`;
const at = key => key.split(',').map(Number);

const area = points => Math.abs(points.reduce((sum, [x, y], i) => {
  const [nx, ny] = points[(i + 1) % points.length];
  return sum + x * ny - nx * y;
}, 0)) / 2;

const shapes = Object.values(topo.objects)[0].geometries;
const rings = shapes.flatMap(shape => (shape.type === 'MultiPolygon' ? shape.arcs : [shape.arcs]).flat().map(refs => {
  const keys = refs.flatMap(ref => (ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref]).map(place));
  return { county: shape.properties.NAME_1, keys: keys.filter((key, i) => key !== keys[(i + 1) % keys.length]) };
}));

for (let dropped = 1; dropped;) {
  dropped = 0;
  const beside = new Map();
  for (const { keys } of rings) keys.forEach((key, i) => {
    const set = beside.get(key) ?? beside.set(key, new Set()).get(key);
    set.add(keys.at(i - 1)).add(keys[(i + 1) % keys.length]);
  });
  const drop = new Set();
  const kept = new Set();
  const bends = [...beside].filter(([, set]) => set.size <= 2)
    .map(([key, set]) => ({ key, set, bend: set.size < 2 ? 0 : area([at(key), ...[...set].map(at)]) }))
    .filter(({ bend }) => bend < SMALLEST_BEND).sort((a, b) => a.bend - b.bend);
  for (const { key, set } of bends) {
    if (kept.has(key)) continue;
    drop.add(key);
    set.forEach(neighbor => kept.add(neighbor));
  }
  for (const ring of rings) {
    if (ring.keys.length <= 4) continue;
    const next = ring.keys.filter(key => !drop.has(key));
    dropped += ring.keys.length - next.length;
    ring.keys = next.filter((key, i) => key !== next[(i + 1) % next.length]);
  }
}

// The file gives Embu a thin arm that runs inside Tharaka-Nithi, and draws as a dark blot. The approved map has one plain border there.
const ARM = ['161.2,238.6', '163.4,239.2', '166.4,240.2', '166.4,242.6', '166.6,243.4', '166.8,240.8', '167.8,239.8', '170.2,240.8', '170.6,240.4', '171.6,241.6', '174.4,241.4', '174.6,240.4'];
const armed = rings.filter(({ county }) => county === 'Embu' || county === 'Tharaka-Nithi');
for (const point of ARM) if (!armed.some(({ keys }) => keys.includes(point))) throw new Error(`The arm of Embu has moved: no point at ${point}`);
for (const ring of armed) ring.keys = ring.keys.filter(key => !ARM.includes(key));

/** The widest place to write a name `lines` lines deep, near the middle. */
function room(points, lines) {
  const [, middle] = center(points);
  const ys = points.map(point => point[1]);
  // Half the height of the words. A small county is measured for smaller ones, which fit once the map is bigger.
  const half = Math.min(lines === 1 ? 4 : 10, (Math.max(...ys) - Math.min(...ys)) * 0.2);
  let best = [0, 0, 0];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.5) {
    const rows = [-half, -half / 2, 0, half / 2, half];
    let spans = [[-Infinity, Infinity]];
    for (const row of rows) {
      const cuts = [];
      points.forEach(([x1, y1], i) => {
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 > y + row) !== (y2 > y + row)) cuts.push(x1 + ((y + row - y1) / (y2 - y1)) * (x2 - x1));
      });
      cuts.sort((a, b) => a - b);
      const next = [];
      for (let i = 0; i + 1 < cuts.length; i += 2) for (const [from, to] of spans) {
        if (Math.min(to, cuts[i + 1]) > Math.max(from, cuts[i])) next.push([Math.max(from, cuts[i]), Math.min(to, cuts[i + 1])]);
      }
      spans = next;
    }
    for (const [from, to] of spans) {
      const width = to - from;
      if (width - Math.abs(y - middle) * 0.7 > best[2] - Math.abs(best[1] - middle) * 0.7 || !best[2]) best = [(from + to) / 2, y, width];
    }
  }
  return [...best, half].map(value => Number(value.toFixed(1)));
}

function center(points) {
  let [sum, cx, cy] = [0, 0, 0];
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    const cross = x * ny - nx * y;
    sum += cross; cx += (x + nx) * cross; cy += (y + ny) * cross;
  });
  return [cx / (3 * sum), cy / (3 * sum)];
}

const round = value => Number(value.toFixed(1));
const write = points => points.map(([x, y], i) => i ? `l${round(x - points[i - 1][0])} ${round(y - points[i - 1][1])}` : `M${x} ${y}`).join('') + 'z';
const counties = shapes.map(shape => {
  const parts = rings.filter(ring => ring.county === shape.properties.NAME_1).map(ring => ring.keys.map(at)).sort((a, b) => area(b) - area(a));
  const name = shape.properties.NAME_1.replace(/([a-z])([A-Z])/g, '$1 $2').replace('Muranga', "Murang'a");
  const [main] = parts;
  const xs = main.map(point => point[0]);
  const ys = main.map(point => point[1]);
  return {
    id: name.toLowerCase().replace(/'/g, '').replace(/\s+/g, '-'), name: name.replace("'", '’'),
    shape: parts.filter((part, i) => !i || area(part) >= SMALLEST_ISLAND).map(write).join('').replace(/ -/g, '-'),
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], middle: center(main).map(round), one: room(main, 1), two: room(main, 2),
  };
}).sort((a, b) => a.name.localeCompare(b.name, 'en'));
if (counties.length !== 47) throw new Error(`${counties.length} counties, not 47`);

writeFileSync('components/kit/countyShapes.ts', `/**
 * Made by scripts/build-county-shapes.mjs from public/kenya-counties.topo.json. Don't edit it by hand.
 *
 * Neighbors share the same border points, so one line shows between them.
 * \`one\` and \`two\` are the best place for a name on one line and on two: x, y, how wide
 * the room is, and half its height.
 */
export interface CountyShape {
  id: string; name: string; shape: string;
  box: readonly [left: number, top: number, right: number, bottom: number];
  middle: readonly [x: number, y: number];
  one: readonly [x: number, y: number, room: number, half: number];
  two: readonly [x: number, y: number, room: number, half: number];
}

export const MAP_SIZE = { width: ${WIDTH}, height: ${height} } as const;

export const COUNTY_SHAPES: readonly CountyShape[] = [
${counties.map(county => `  ${JSON.stringify(county)},`).join('\n')}
];
`);
console.log(counties.length, 'counties,', height, 'high,', rings.reduce((sum, ring) => sum + ring.keys.length, 0), 'points');
