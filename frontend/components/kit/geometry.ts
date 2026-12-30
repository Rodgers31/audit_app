/** The shapes behind the kit pictures. Coordinates are rounded so the server and the browser draw the same path. */
const at = (value: number) => value.toFixed(1);

/** A torn edge: how far each point sits from a straight cut, from top to bottom. */
export function tearPoints(height: number, seed = 0, depth = 5): [y: number, dx: number][] {
  const count = Math.max(4, Math.round(height / 11));
  return Array.from({ length: count + 1 }, (_, i) => [
    (height * i) / count,
    (i % 2 ? depth : -depth) * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + seed))),
  ]);
}

/** One piece of a note between two edges. A null edge is cut straight. */
export function piecePath(left: number, right: number, height: number, leftSeed: number | null, rightSeed: number | null, depth = 5) {
  const straight: [number, number][] = [[0, 0], [height, 0]];
  const leftEdge = leftSeed === null ? straight : tearPoints(height, leftSeed, depth);
  const rightEdge = rightSeed === null ? straight : tearPoints(height, rightSeed, depth);
  const up = [...leftEdge].reverse().map(([y, dx]) => `${at(left + dx)} ${at(y)}`);
  const down = rightEdge.map(([y, dx]) => `${at(right + dx)} ${at(y)}`);
  return `M${[...up, ...down].join('L')}Z`;
}

/** The fine printed lines on a banknote. */
export function wavePath(width: number, height: number) {
  const step = width > 500 ? 14 : 9;
  const lines: string[] = [];
  for (let row = 0; row <= Math.floor(height / 8.2); row += 1) {
    const points: string[] = [];
    for (let x = -4; x < width + step + 4; x += step) {
      points.push(`${x} ${at(8.2 * row + 6 + 5.5 * Math.sin(x / 17 + row * 0.42))}`);
    }
    lines.push(`M${points.join('L')}`);
  }
  return lines.join('');
}

export interface Rect<T> { item: T; x: number; y: number; width: number; height: number }

/** Blocks whose areas match their amounts, kept as close to square as they fit. */
export function squarify<T extends { value: number }>(items: readonly T[], x: number, y: number, width: number, height: number): Rect<T>[] {
  const rest = items.filter(item => item.value > 0).sort((a, b) => b.value - a.value);
  const total = rest.reduce((sum, item) => sum + item.value, 0);
  if (!total) return [];
  const scale = (width * height) / total;
  const worst = (row: T[], side: number) => {
    const areas = row.map(item => item.value * scale);
    const sum = areas.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...areas)) / sum ** 2, sum ** 2 / (side * side * Math.min(...areas)));
  };
  const out: Rect<T>[] = [];
  while (rest.length) {
    const side = Math.min(width, height);
    const row = [rest.shift()!];
    while (rest.length && worst([...row, rest[0]], side) <= worst(row, side)) row.push(rest.shift()!);
    const thickness = (row.reduce((sum, item) => sum + item.value, 0) * scale) / side;
    let offset = 0;
    for (const item of row) {
      const length = (item.value * scale) / thickness;
      out.push(width >= height
        ? { item, x, y: y + offset, width: thickness, height: length }
        : { item, x: x + offset, y, width: length, height: thickness });
      offset += length;
    }
    if (width >= height) { x += thickness; width -= thickness; } else { y += thickness; height -= thickness; }
  }
  return out;
}
