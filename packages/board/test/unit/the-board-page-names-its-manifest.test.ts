import { describe, it, expect } from 'vitest';
import {
  APP_ICONS,
  FALLBACK_APP_NAME,
  PNG_SIGNATURE,
  appAssetAt,
  appManifestFor,
  appNameOf,
  renderIconPng,
} from '../../src/server/app-manifest.js';

describe('the app name', () => {
  it('is the basename of the served root', () => {
    expect(appNameOf('/Users/someone/work/tiny-garden')).toBe('tiny-garden');
    expect(appNameOf('/Users/someone/work/tiny-garden/')).toBe('tiny-garden');
  });

  it('falls back to the page title for an empty or root path', () => {
    expect(appNameOf('')).toBe(FALLBACK_APP_NAME);
    expect(appNameOf(undefined)).toBe(FALLBACK_APP_NAME);
    expect(appNameOf('/')).toBe(FALLBACK_APP_NAME);
  });
});

describe('the manifest', () => {
  it('starts and scopes at its own directory and names the root', () => {
    const manifest = appManifestFor('/srv/boards/garden');
    expect(manifest).toMatchObject({ name: 'garden', short_name: 'garden', start_url: './', scope: './', display: 'standalone' });
    expect(manifest.icons.map((icon) => icon.src).filter((src) => src.startsWith('/'))).toEqual([]);
  });

  it('is answered with its media type, and an unknown path is not', () => {
    expect(appAssetAt('/manifest.webmanifest', '/x/garden')?.type).toBe('application/manifest+json');
    expect(appAssetAt('/icon-999.png', '/x/garden')).toBeUndefined();
    expect(appAssetAt('/../icon.svg', '/x/garden')).toBeUndefined();
  });
});

describe('the icons', () => {
  it('render each PNG with the signature and the declared size', () => {
    for (const icon of APP_ICONS.filter((i) => i.type === 'image/png')) {
      const body = icon.body();
      const size = Number(icon.sizes.split('x')[0]);
      expect(body.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
      expect(body.readUInt32BE(16)).toBe(size);
      expect(body.readUInt32BE(20)).toBe(size);
    }
  });

  it('paint the favicon colours', () => {
    expect(renderIconPng(16).length).toBeGreaterThan(PNG_SIGNATURE.length);
    const svg = APP_ICONS[0].body().toString('utf8');
    for (const colour of ['#94a3b8', '#22c55e', '#8b5cf6']) expect(svg).toContain(colour);
  });
});
