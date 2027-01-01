import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { CSSProperties, ReactNode } from 'react';
import sharp from 'sharp';
import { pictureSource } from '@/components/admin/kit/PostPicture';
import type { FigurePicture, PostFigure } from '@/components/admin/kit/types';
import { pictureSizes } from '@/lib/admin/pictureFit';
import { piecePath, wavePath } from '@/components/kit/geometry';

/**
 * The picture file a post carries. It is `PostPicture` drawn again for
 * `next/og`, which knows flex boxes but not the page's stylesheet, so the two
 * must change together. Every length is in the page's own units: 360 across.
 */
export const PICTURE_SIDE = 1080;
const u = (units: number) => units * (PICTURE_SIDE / 360);
const WIDE = 316;
const COLOR = {
  paper: '#fffefa', ink: '#101b14', muted: '#54626a', edge: '#d8d0c1', pale: '#cfc6b4', sand: '#e3dccd',
  red: '#b8352b', green: '#174a34', greenText: '#176b49', redPale: '#c98f84', flagRed: '#c9473d',
};

const fit = (words: string, most: number, width = WIDE, each = 0.36) => Math.min(most, width / (each * Math.max(1, words.length)));
function amounts(picture: FigurePicture): number[] | null {
  const all = picture.parts.map(part => part.amount);
  return all.length > 1 && all.every((amount): amount is number => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) ? all : null;
}
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
function firstShare(picture: FigurePicture): number | null {
  const all = amounts(picture);
  return all && sum(all) > 0 ? all[0] / sum(all) : null;
}

/** A drawing handed over as a file, so its shapes are read exactly as written. */
function Shape({ view, width, height, style, children }: { view: string; width: number; height: number; style?: CSSProperties; children: string }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" width="${u(width)}" height="${u(height)}">${children}</svg>`;
  // eslint-disable-next-line @next/next/no-img-element
  return <img alt='' width={u(width)} height={u(height)} style={style} src={`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`} />;
}

function Words({ size, children, style }: { size: number; children: string; style?: CSSProperties }) {
  return <div style={{ display: 'flex', fontSize: u(size), textWrap: 'balance', ...style }}>{children}</div>;
}
const small: CSSProperties = { marginTop: u(12), fontWeight: 600, lineHeight: 1.1 };

function Note({ picture, tone }: { picture: FigurePicture; tone: string }) {
  const share = firstShare(picture);
  if (share === null) return null;
  const H = 110, gap = 12, room = WIDE - gap;
  const cut = Math.min(room - 52, Math.max(52, room * share));
  const [left, right] = picture.parts;
  const number = (words: string, width: number) => fit(words, 62, width - 22, 0.44);
  const label = (from: number, width: number, top: number, size: number, words: string) => (
    <div style={{ position: 'absolute', left: u(from), top: u(top), width: u(width), height: u(H), display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: u(size), lineHeight: 1 }}>{words}</div>
  );
  return (
    <div style={{ display: 'flex', position: 'relative', width: u(WIDE), height: u(H + 6), marginTop: u(16) }}>
      <Shape view={`0 0 ${WIDE} ${H + 6}`} width={WIDE} height={H + 6} style={{ position: 'absolute', left: 0, top: 0 }}>{
        `<path d="${piecePath(0, cut, H, null, 1, 7)}" fill="${tone}"/><path d="${wavePath(cut, H)}" fill="none" stroke="#fff" stroke-opacity=".22"/>`
        + `<path transform="translate(${gap} 3)" d="${piecePath(cut, room, H, 1, null, 7)}" fill="${COLOR.green}"/>`
      }</Shape>
      {label(0, cut, 0, number(left.value, cut), left.value)}
      {label(cut + gap, room - cut, 3, Math.min(42, number(right.value, room - cut)), right.value)}
    </div>
  );
}

/** The site's stamp. Its worn ink is the paper showing through, by the same noise. */
function Stamp({ words, tone, size }: { words: string; tone: string; size: number }) {
  const worn = `<filter id="w" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="4" result="n"/>`
    + `<feColorMatrix in="n" type="matrix" values="0 0 0 0 1 0 0 0 0 .996 0 0 0 0 .98 0 0 0 9 -5.1"/></filter><rect width="360" height="160" filter="url(#w)"/>`;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', margin: `${u(20)}px 0 0 ${u(8)}px` }}>
      <div style={{ display: 'flex', position: 'relative', overflow: 'hidden', transform: 'rotate(-7deg)', color: tone, border: `${u(4)}px solid ${tone}`, borderRadius: u(5), padding: u(3) }}>
        <div style={{ display: 'flex', border: `1px solid ${tone}`, borderRadius: 2, padding: `${u(7)}px ${u(15)}px`, fontSize: u(size), letterSpacing: '0.03em', lineHeight: 1.02, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{words}</div>
        <Shape view='0 0 360 160' width={360} height={160} style={{ position: 'absolute', left: u(-4), top: u(-4) }}>{worn}</Shape>
      </div>
    </div>
  );
}

/**
 * The words one under another, and what is fixed to the picture's own corners.
 * They are kept apart because next/og places a fixed thing by its parent.
 */
function drawing(picture: FigurePicture, tone: string): { words: ReactNode[]; fixed: ReactNode } {
  const { style, top, big, bottom, parts } = picture;
  const share = firstShare(picture), sizes = pictureSizes(picture), at = (size: number) => size * sizes.scale;
  const under = bottom ? <Words key='under' size={at(20)} style={small}>{bottom}</Words> : null;
  if (style === 'note') {
    return { fixed: null, words: [
      <Words key='top' size={at(31)}>{top}</Words>, <Note key='note' picture={picture} tone={tone} />,
      bottom ? <Words key='after' size={at(21)} style={{ marginTop: u(12), color: COLOR.greenText }}>{bottom}</Words> : null,
    ] };
  }
  if (style === 'receipt') {
    return { fixed: null, words: [
      <Words key='top' size={at(27)}>{top}</Words>,
      <div key='paper' style={{ display: 'flex', flexDirection: 'column', marginTop: u(16), padding: `${u(12)}px ${u(14)}px`, border: '1px dashed #a79f8f', background: '#fff', fontFamily: 'Mono', fontWeight: 400, fontSize: u(at(14)), lineHeight: 1.4 }}>
        {parts.map(part => (
          <div key={part.label} style={{ display: 'flex', justifyContent: 'space-between', padding: `${u(3)}px 0` }}>
            <div style={{ display: 'flex', flex: 1, marginRight: u(8) }}>{part.label}</div>
            <div style={{ display: 'flex', fontWeight: 600, whiteSpace: 'nowrap' }}>{part.value}</div>
          </div>
        ))}
      </div>,
      under,
    ] };
  }
  if (style === 'stamp') {
    const each = amounts(picture), all = each?.every(Number.isInteger) ? sum(each) : 0;
    const square = (WIDE - 15 * 5) / 16;
    return {
      words: [<Words key='top' size={at(36)}>{top}</Words>, <Stamp key='stamp' words={big} tone={tone} size={sizes.stamp} />, under],
      fixed: each && all > 1 && all <= 64 ? (
        <div style={{ position: 'absolute', left: u(22), bottom: u(56), width: u(WIDE), display: 'flex', flexDirection: 'column' }}>
          {Array.from({ length: Math.ceil(all / 16) }, (_, row) => (
            <div key={row} style={{ display: 'flex', marginTop: row ? u(5) : 0 }}>
              {Array.from({ length: Math.min(16, all - row * 16) }, (_, i) => (
                <div key={i} style={{ width: u(square), height: u(14), marginRight: i < 15 ? u(5) : 0, background: row * 16 + i < each[0] ? tone : COLOR.pale }} />
              ))}
            </div>
          ))}
        </div>
      ) : null,
    };
  }
  if (style === 'bar') {
    return {
      words: [
        top ? <Words key='top' size={at(25)}>{top}</Words> : null,
        <Words key='big' size={at(42)} style={{ color: tone, marginTop: top ? u(4) : 0 }}>{big}</Words>,
        <div key='under' style={{ display: 'flex', marginTop: u(10), fontSize: u(at(24)), fontWeight: 600, lineHeight: 1.1 }}>{bottom}</div>,
      ],
      fixed: share === null ? null : (
        <div style={{ position: 'absolute', left: u(22), bottom: u(72), width: u(WIDE), height: u(44), display: 'flex', background: COLOR.sand }}>
          <div style={{ width: u(WIDE * share), height: '100%', background: tone }} />
        </div>
      ),
    };
  }
  return {
    words: [
      <Words key='top' size={at(25)}>{top}</Words>,
      <div key='big' style={{ display: 'flex', margin: `${u(6)}px 0 ${u(8)}px`, color: tone, fontSize: u(sizes.big), lineHeight: 0.95, whiteSpace: 'nowrap' }}>{big}</div>,
      <Words key='bottom' size={at(25)}>{bottom}</Words>,
    ],
    fixed: picture.art === 'bills' ? (
      <Shape view='0 0 132 104' width={132} height={104} style={{ position: 'absolute', right: u(18), bottom: u(50) }}>{
        Array.from({ length: 24 }, (_, i) => `<rect x="${1 + (i * 37) % 11}" y="${96 - i * 4}" width="118" height="3.2" fill="${i % 3 === 0 ? COLOR.red : COLOR.redPale}"/>`).join('')
        + `<path d="M0 101h132" stroke="${COLOR.ink}" stroke-width="2"/>`
      }</Shape>
    ) : null,
  };
}

type Drawn = Pick<PostFigure, 'picture' | 'source' | 'early'>;
function Picture({ figure }: { figure: Drawn }) {
  const { picture } = figure;
  const tone = (picture.tone ?? (picture.style === 'stamp' ? 'good' : 'bad')) === 'good' ? COLOR.greenText : COLOR.red;
  const { words, fixed } = drawing(picture, tone);
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%', overflow: 'hidden', border: `1px solid ${COLOR.edge}`, background: COLOR.paper, color: COLOR.ink, fontFamily: 'Display', fontWeight: 700, lineHeight: 1.02 }}>
      <div style={{ display: 'flex', height: u(7), flexShrink: 0 }}>
        {[COLOR.ink, COLOR.flagRed, COLOR.greenText].map(color => <div key={color} style={{ flex: 1, background: color }} />)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: `${u(20)}px ${u(22)}px ${u(46)}px` }}>{words}</div>
      {fixed}
      <div style={{ position: 'absolute', left: u(22), bottom: u(16), width: u(WIDE), display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: COLOR.muted, fontFamily: 'Sans', fontWeight: 400, fontSize: u(11.5), lineHeight: 1.25 }}>
        <div style={{ display: 'flex', flex: 1, marginRight: u(8) }}>{pictureSource(figure)}</div>
        <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, color: COLOR.ink, fontFamily: 'Display', fontWeight: 700, fontSize: u(15), lineHeight: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: u(20), height: u(20), marginRight: u(6), borderRadius: u(2), background: COLOR.ink, color: '#fff', fontSize: u(11) }}>AG</div>
          AUDITGAVA
        </div>
      </div>
    </div>
  );
}

// next/og can't read the site's woff2 files. These are the same letters, unpacked.
const FONTS = [
  ['Display', 600, 'barlow-condensed-600.ttf'], ['Display', 700, 'barlow-condensed-700.ttf'],
  ['Mono', 400, 'ibm-plex-mono-400.ttf'], ['Mono', 600, 'ibm-plex-mono-600.ttf'], ['Sans', 400, 'public-sans-400.ttf'],
] as const;
let fonts: Promise<{ name: string; weight: 400 | 600 | 700; style: 'normal'; data: Buffer }[]> | undefined;
const letters = () => (fonts ??= Promise.all(FONTS.map(async ([name, weight, file]) => (
  { name, weight, style: 'normal' as const, data: await readFile(join(process.cwd(), 'app/fonts/picture', file)) }
))).catch(error => { fonts = undefined; throw error; }));

/** The JPEG, 1080 by 1080. */
export async function pictureFile(figure: Drawn): Promise<Buffer> {
  const drawn = new ImageResponse(<Picture figure={figure} />, { width: PICTURE_SIDE, height: PICTURE_SIDE, fonts: await letters() });
  return sharp(Buffer.from(await drawn.arrayBuffer())).flatten({ background: COLOR.paper }).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
}
