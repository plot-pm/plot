import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

/** The page's own title, and the app's name where the served root yields none. */
export const FALLBACK_APP_NAME = 'Plot board';

/** The bars of the page's inline favicon, in its 16-unit view box. */
const BARS = [
  { x: 1, height: 12, rgb: [0x94, 0xa3, 0xb8] },
  { x: 6, height: 9, rgb: [0x22, 0xc5, 0x5e] },
  { x: 11, height: 6, rgb: [0x8b, 0x5c, 0xf6] },
] as const;
const BAR_TOP = 2;
const BAR_WIDTH = 4;
const BAR_RADIUS = 1;
const BACKGROUND = [0xff, 0xff, 0xff] as const;
const BACKGROUND_HEX = '#ffffff';

/** The PNG sizes served: 180 for iOS's touch icon, 192 and 512 for Android's install. */
export const PNG_SIZES = [180, 192, 512] as const;

/** One icon the board serves from memory. */
export interface AppIcon {
  /** The path, relative to the page, with no leading slash. */
  src: string;
  type: 'image/png' | 'image/svg+xml';
  /** `<n>x<n>`, or `any` for the SVG. */
  sizes: string;
  body: () => Buffer;
}

/** The web app manifest the board serves at `manifest.webmanifest`. */
export interface AppManifest {
  name: string;
  short_name: string;
  start_url: './';
  scope: './';
  display: 'standalone';
  background_color: string;
  theme_color: string;
  icons: { src: string; sizes: string; type: string }[];
}

/**
 * Names the app after the repository the board serves.
 *
 * @param repoRoot - the served root, a filesystem path
 * @returns the root's basename, or {@link FALLBACK_APP_NAME} where the root is empty or yields no basename
 */
export const appNameOf = (repoRoot: string | undefined): string => {
  if (!repoRoot || repoRoot.trim() === '') return FALLBACK_APP_NAME;
  const name = path.basename(path.resolve(repoRoot));
  return name === '' ? FALLBACK_APP_NAME : name;
};

/** The SVG icon: the favicon's three bars on an opaque square. */
export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 20 20"><rect x="-2" y="-2" width="20" height="20" fill="${BACKGROUND_HEX}"/>${BARS.map(
  (bar) =>
    `<rect x="${bar.x}" y="${BAR_TOP}" width="${BAR_WIDTH}" height="${bar.height}" rx="${BAR_RADIUS}" fill="#${bar.rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}"/>`,
).join('')}</svg>`;

const insideRoundedRect = (px: number, py: number, x: number, y: number, w: number, h: number, r: number): boolean => {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};

const chunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
};

/** The 8 bytes every PNG file starts with. */
export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Renders the icon as an opaque RGB PNG of `size` × `size` pixels, with 4 × 4
 * samples per pixel for the bars' rounded edges. The art takes the same 20-unit
 * view box as {@link ICON_SVG}.
 */
export const renderIconPng = (size: number): Buffer => {
  const unit = size / 20;
  const samples = 4;
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const ux = (x + (sx + 0.5) / samples) / unit - 2;
          const uy = (y + (sy + 0.5) / samples) / unit - 2;
          const bar = BARS.find((b) => insideRoundedRect(ux, uy, b.x, BAR_TOP, BAR_WIDTH, b.height, BAR_RADIUS));
          const rgb = bar ? bar.rgb : BACKGROUND;
          sum[0] += rgb[0];
          sum[1] += rgb[1];
          sum[2] += rgb[2];
        }
      }
      const at = row + 1 + x * 3;
      rows[at] = Math.round(sum[0] / samples ** 2);
      rows[at + 1] = Math.round(sum[1] / samples ** 2);
      rows[at + 2] = Math.round(sum[2] / samples ** 2);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};

const once = (make: () => Buffer): (() => Buffer) => {
  let made: Buffer | undefined;
  return () => (made ??= make());
};

/** Every icon the board serves, the SVG first. */
export const APP_ICONS: readonly AppIcon[] = [
  { src: 'icon.svg', type: 'image/svg+xml', sizes: 'any', body: once(() => Buffer.from(ICON_SVG)) },
  ...PNG_SIZES.map(
    (size): AppIcon => ({ src: `icon-${size}.png`, type: 'image/png', sizes: `${size}x${size}`, body: once(() => renderIconPng(size)) }),
  ),
];

/**
 * The board's web app manifest, named after the served repository. `start_url`
 * and `scope` are relative to the manifest, so a board served under a path
 * installs with that path as its scope.
 */
export const appManifestFor = (repoRoot: string | undefined): AppManifest => {
  const name = appNameOf(repoRoot);
  return {
    name,
    short_name: name,
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: BACKGROUND_HEX,
    theme_color: BACKGROUND_HEX,
    icons: APP_ICONS.map(({ src, sizes, type }) => ({ src, sizes, type })),
  };
};

/** The answer to a GET of `pathname`, or `undefined` where it names no manifest or icon. */
export const appAssetAt = (
  pathname: string,
  repoRoot: string | undefined,
): { type: string; body: Buffer } | undefined => {
  if (pathname === '/manifest.webmanifest') {
    return { type: 'application/manifest+json', body: Buffer.from(JSON.stringify(appManifestFor(repoRoot))) };
  }
  const icon = APP_ICONS.find((i) => pathname === `/${i.src}`);
  return icon ? { type: icon.type, body: icon.body() } : undefined;
};
