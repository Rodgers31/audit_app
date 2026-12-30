/** One small figure for one person, four for a household. A picture beside its words, so it is not read out. */
export function People({ count, height = 25 }: { count: number; height?: number }) {
  return (
    <svg width={count * 17 * (height / 25)} height={height} viewBox={`0 0 ${count * 17} 25`} aria-hidden='true' focusable='false' style={{ fill: 'var(--kit-green)' }}>
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${i * 17} 0)`}><circle cx='8' cy='5' r='5' /><path d='M0 25v-5a8 8 0 0 1 16 0v5z' /></g>
      ))}
    </svg>
  );
}
