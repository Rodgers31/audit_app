import { useId } from 'react';
import styles from './learn.module.css';

const KENYA = 'M38.7,320L43.3,314.3L46,309L47,302L48.3,298.3L54.3,294.3M8,379.7L6.3,377.3L4.7,369.7L14.7,355L18.7,350.3L17.7,344L19.3,342L21,335L24.7,332L29.7,330.7L33.7,325.3L33.7,322.3L35.7,320.7L38.7,320M526.3,344.3L527.7,347L527,376L528,378.7L528,437.3L529,440L535,448.7L544.3,461L548.7,465L563,485.7L570,494L570.7,495.7L570.3,498.3L567.7,501M6.7,437L5.7,432L5.7,414L6.7,406.3L8.3,402.7M159,532.7L159.7,534L171.3,540.7L177.7,545.7L196.7,554.7L271.7,596.7L282,604.7L283,610.3L284,612M435.7,670L437.7,668.3L441.3,661L444.3,651.7L444.3,646.3L447.7,640L449.3,634L452,628.7L454.3,626.3L460.7,622.7L463.3,619.7L463.3,613.7L465.7,609.7L466.3,604L469.3,600L469,598.3L467,596.7L466.3,595L468.3,579.3M340.3,683.7L342.7,686.3L377,709.3L392,720.7L394.7,722.3L397,722.3L400.3,719.3L402.7,719.7L407,722L408.7,722L410,721L410,717.7L414,715L415.7,709L420.7,703.3L425.3,689L427,686.3L427.3,683.7M506,560L510.3,558.7L514,555.3L514.7,552.7L514,550.3L515,549.3L519,547.7L523.7,549L525.7,547L526.7,543.7L525.3,542L523.7,541.7L522.3,540.3L521.7,530.7L525.3,531L526.3,529.7L530.7,529L535.7,525.7L537.7,526L540,527.7L541.7,527.7L543,526.3L543,524L544,523.3L547,526L548.3,526L552.3,521L559.3,514.7L560.3,512.3L563.3,510L564.7,505.7L567.7,502L567.7,501M528.7,538L529.7,537L537.7,535.3L540,533.7L539.7,531L537.7,529L534.3,528.7M528.7,538L527,540L525.3,538.7L525,535.3L525.7,534L534.3,528.7M437.3,107.3L438,104L442.7,94.3L446.7,90.7L461.7,83.7L467.3,80L481.3,75.3L500,66.7L505.3,65.3L510,62.7L513.3,63.3L518.7,68.7L522.7,71L533,81.3L539.3,85L570.3,85.7L589,84.3L590.3,83.7L593.3,84L593.7,85.3L589.3,92.3L577,108.3L572.7,115.7L552,145L527.7,168.7L526.7,171L527,214.3L525.7,217M162.7,50L164,49.3L185,50L201.3,50L205.7,49.3L207,50L220.7,50L225.7,51.3L235.3,55.7L241.7,61.7L250,65.7L258.7,72L269.3,78.3L273,81.7L289.7,92.3L299,99.3L305.3,102.3L309.7,107L315,111L327,111L331.7,112L337.3,112L339,111L342.3,111L344.3,109.3L346.3,109.3L349,111.7L357,111.7L361,115.3L372.3,118.7L387,117.3L394.3,121L401.3,121.3L402.3,122M6.7,437L6.7,450.3L8,452L11,452L14,454.7L18.3,454.3L36.3,464L40.7,467.3L46.7,470L52.7,474L62.7,479.3L64.3,479.3M427.3,683.7L428.7,683L430.3,679L433.3,676L435.7,670M64.3,479.3L66.7,481.7L107.3,505.3L118.3,510.3L154,531L157.3,532.7L159,532.7M8,379.7L8,382.7L10,387.3L8,399.3L8.3,402.7M284,612L284,622.7L282.3,625.3L279.3,627.3L276.3,631L277.7,637.3L278.3,638L283,637.7L286.3,639.3L288,641.7L289,646.7L291.3,650L336,681.7L340.3,683.7M468.3,579.3L474.3,572.7L482,567.7L489.7,565L492.7,565L499.3,566.7L502.7,564.3L506,560M54.3,294.3L55.7,292.3L59,290.7L61,288.7L69,287.3L72.3,284.3M81,196.3L80.7,194.3L78,191L77,188.3L74.3,187.3L69.3,180.7L68.3,178.3L68.7,174L67,169.7L64,166.7L60,166.3L55,161L53.3,151L52,147.7L50.7,146.3L46,144.3L44.3,142L43.7,134L40.3,128.3L41.3,124.7L41,121L44,118.3L44.7,116L44.3,107L38.7,102.7L32.7,103L29.3,99.3L25,99L23.7,97.7L23.7,96.3L26.7,94.3L27,93L26,91.7L19.7,92.3L18.7,91.3L20.3,86L16.3,82L17.3,77.7L15,74L14.7,70L11.7,66.3L11.3,63.3L12,62L38.7,36.3L81,18.3L102.3,10.7L107.3,10L111.3,7.7L114.3,4.7L116,4.7L117,5.7L116.3,9L117,12L122.7,12L124,13.3L121.7,25.7L127.3,35.3L129,36.3L136,36.3L139.3,33.3L141.7,32.7L144.7,36L148.7,36.3L150.3,37.3L154,42.3L162.7,50M525.7,217L526.7,220L527.3,230.7L527.3,334L527,343L526.3,344.3M402.3,122L404.3,121.3L415.7,122.7L418.7,126L420,126.3L421.3,125.3L422.7,121.7L425.3,118.3L434,109.7L437.3,107.3M72.3,284.3L71.7,280.7L69.7,277.3L70,273.7L73,270L74.7,265.3L76.7,263.3L79.7,262L82,259.3L83.7,256L84.7,250L84.7,233.3L83.3,229.7L78.7,203.7L78.7,199.7L81,196.3';
const DISPLAY = "var(--font-audit-display), 'Arial Narrow', sans-serif";

const SIZES = {
  wide: { w: 560, h: 236, edge: 12, left: 28, to: 111, lines: [151], size: 33, rule: [165, 524], stamp: [480, 84, 50, 58, 4], map: [457, 38.6, 0.0767], word: [126, 19], mark: [422, 107.8, 27.6], waves: 316.2 },
  phone: { w: 300, h: 176, edge: 9, left: 25, to: 77.6, lines: [105.6, 131.6], size: 23, rule: [145.6, 267], stamp: [247, 57, 35, 41, 4], map: [231.5, 25.9, 0.0517], word: [86, 13], mark: [210, 73.3, 18.6], waves: 138.7 },
} as const;

/** A letter addressed to the office that must fix it. The stamp says county or national. */
export default function Envelope({ to, lines, label, prefix, stamp, national }: {
  to: string;
  /** The same name on two lines, for phones */
  lines: readonly [string, string];
  label: string; prefix: string; stamp: string; national: boolean;
}) {
  const id = useId();
  const draw = (kind: keyof typeof SIZES) => {
    const { w, h, edge, left, to: toY, lines: rows, size, rule, stamp: [x, y, halfWidth, halfHeight, inset], map, word, mark: [cx, cy, r], waves } = SIZES[kind];
    const stripes = `${id}${kind}`;
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className={kind === 'wide' ? styles.wideOnly : styles.phoneOnly} style={{ maxWidth: w }} role='img' aria-label={label}>
        <defs>
          <pattern id={stripes} width='48' height='48' patternUnits='userSpaceOnUse' patternTransform='skewX(-35)'>
            <rect width='48' height='48' fill='#fff' /><rect width='12' height='48' fill='#101B14' />
            <rect x='16' width='12' height='48' fill='var(--kit-red)' /><rect x='32' width='12' height='48' fill='var(--kit-green)' />
          </pattern>
        </defs>
        <rect x='1' y='1' width={w - 2} height={h - 2} rx='4' fill={`url(#${stripes})`} stroke='var(--kit-paper-line)' />
        <rect x={edge} y={edge} width={w - 2 * edge} height={h - 2 * edge} rx='2' fill='var(--kit-paper)' />
        <g transform={`rotate(2 ${x} ${y})`}>
          <rect x={x - halfWidth} y={y - halfHeight} width={2 * halfWidth} height={2 * halfHeight} fill='#fff' stroke='var(--kit-paper-line)' strokeWidth='3' strokeDasharray='3 3' />
          <rect x={x - halfWidth + inset} y={y - halfHeight + inset} width={2 * (halfWidth - inset)} height={2 * (halfHeight - inset)} fill={national ? 'var(--kit-teal)' : 'var(--kit-green)'} />
          <path d={KENYA} transform={`translate(${map[0]} ${map[1]}) scale(${map[2]})`} fill='none' stroke='#fff' strokeWidth={1.6 / map[2]} />
          <text x={x} y={word[0]} textAnchor='middle' fill='#fff' style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: word[1] }}>{stamp}</text>
        </g>
        <g fill='none' stroke='rgb(var(--c-neutral-text))' strokeOpacity='.38' strokeWidth='1.6'>
          <circle cx={cx} cy={cy} r={r} /><circle cx={cx} cy={cy} r={r * 2 / 3} />
          {[-9, -1, 7].map(step => <path key={step} d={`M${waves} ${cy + step}q10 -5 20 0t20 0t20 0`} />)}
        </g>
        <text x={left} y={toY} fill='rgb(var(--c-neutral-muted))' style={{ fontFamily: 'var(--font-audit-sans), system-ui, sans-serif', fontSize: 14 }}>{prefix}</text>
        {rows.map((row, index) => (
          <text key={row} x={left} y={row} fill='rgb(var(--c-neutral-text))' style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: size }}>{kind === 'wide' ? to : lines[index]}</text>
        ))}
        <path d={`M${left} ${rule[0]}H${rule[1]}`} stroke='var(--kit-paper-line)' />
      </svg>
    );
  };
  return <>{draw('wide')}{draw('phone')}</>;
}
