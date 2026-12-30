/** The seven small pictures in the phone menu. Lines follow the text color, so they show in the dark too. */
import type { ReactNode } from 'react';

const KENYA = 'M72 284L75 265L84 256L85 233L79 204L77 188L68 178L60 166L53 151L44 142L40 128L45 116L39 103L25 99L20 86L15 74L39 36L81 18L102 11L114 5L124 13L127 35L142 33L154 42L163 50L185 50L201 50L221 50L235 56L250 66L269 78L290 92L299 99L310 107L327 111L344 109L361 115L387 117L401 121L419 126L434 110L443 94L462 84L481 75L500 67L513 63L523 71L533 81L570 86L589 84L577 108L552 145L528 169L527 214L527 231L527 334L527 376L528 437L535 449L544 461L563 486L571 496L563 510L552 521L542 528L526 530L526 547L515 553L503 564L482 568L468 579L466 595L463 614L454 626L448 640L441 661L433 676L427 686L421 703L414 715L403 720L377 709L343 686L291 650L283 638L284 612L272 597L197 555L178 546L160 534L118 510L67 482L53 474L41 467L18 454L7 437L6 414L8 399L8 383L5 370L15 355L19 342L30 331L36 321L46 309L54 294L69 287Z';

function Picture({ children }: { children: ReactNode }) {
  return <svg viewBox='0 0 46 34' width='46' height='34' aria-hidden='true' stroke='currentColor' strokeWidth='1.5' strokeLinejoin='round' fill='none'>{children}</svg>;
}
const paper = 'var(--kit-paper)';
const line = 'var(--kit-dash)';
const green = 'var(--kit-green)';
const gold = 'var(--kit-amber)';

export const MENU_ART = {
  home: <Picture><path d='M7 16L23 4l16 12' strokeWidth='2.4' strokeLinecap='round' /><path d='M11 15v15h24V15L23 6z' fill={paper} strokeWidth='1.6' /><path d='M19.5 20h7v10h-7z' fill={green} stroke='none' /></Picture>,
  debt: <Picture>{[8, 6.5, 9, 7, 8.5].map((x, i) => <rect key={x} x={x} y={27 - i * 5} width='30' height='5.5' rx='1' fill={i % 2 ? paper : 'var(--kit-paper-back)'} strokeWidth='1.3' />)}<path d='M3 33.2h40' strokeWidth='1.6' /></Picture>,
  budget: <Picture><g strokeWidth='1.3'><path d='M2 8h21l-2 3.6 2.6 3.6-2.6 3.6 2.6 3.6-2 3.6H2z' fill={green} /><path d='M28 6.5l16 1.4v18.2l-17 1.4 2-3.9-2.6-3.6 2.6-3.6-2.6-3.6 2.6-3.6z' fill={gold} /></g><circle cx='11' cy='17' r='4.2' stroke='#fff' strokeOpacity='.65' strokeWidth='1.3' /></Picture>,
  counties: <svg viewBox='-20 -14 640 760' width='46' height='36' aria-hidden='true'><path d={KENYA} fill={gold} stroke='currentColor' strokeWidth='26' strokeLinejoin='round' /></svg>,
  money: <Picture><path d='M12 2h22v29l-3.7-2.6L26.7 31 23 28.4 19.3 31l-3.6-2.6L12 31z' fill={paper} /><path d='M16 8h14M16 13h9M28 13h2M16 18h9M28 18h2' stroke={line} strokeWidth='1.7' /><path d='M16 23.5h14' stroke='var(--kit-green-text)' strokeWidth='2.4' /></Picture>,
  audits: <Picture><path d='M12 2h16l6 6v24H12z' fill={paper} /><path d='M28 2v6h6' /><path d='M16 9h8M16 13h13' stroke={line} strokeWidth='1.7' /><g stroke='var(--kit-amber-text)'><rect x='15' y='18' width='22' height='9' rx='1.5' fill={paper} strokeWidth='2' transform='rotate(-9 26 22)' /><path d='M20 23.7l12-1.9' strokeWidth='2.2' /></g></Picture>,
  learn: <Picture><path d='M23 7C18 3.5 10 3.5 4 5.5v22c6-2 14-2 19 1.5 5-3.5 13-3.5 19-1.5v-22C36 3.5 28 3.5 23 7z' fill={paper} /><path d='M23 7v22' /><path d='M8.5 11.5c3.5-.8 7-.7 10 .6M8.5 16.5c3.5-.8 7-.7 10 .6M27.5 12.1c3-1.3 6.5-1.4 10-.6M27.5 17.1c3-1.3 6.5-1.4 10-.6' stroke={line} strokeWidth='1.6' /></Picture>,
};
