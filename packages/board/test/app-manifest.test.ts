// The board installs as an app: the manifest, its icons and the page head links.
//
// The served root is the `tiny-garden` fixture, so a manifest that names a
// fixed `Plot board` instead of the repository fails the name assertion.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, fetchRaw, request } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures/tiny-garden');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** GET `pathname` as bytes, with optional request headers. */
const fetchBytes = (port, pathname, headers = {}) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: 'localhost', port, path: pathname, headers }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on('error', reject);
  });

/** The `href` of every `<link rel="<rel>">` in `html`'s head. */
const linkHrefs = (html, rel) => {
  const head = html.slice(0, html.indexOf('</head>'));
  return [...head.matchAll(/<link\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => new RegExp(`rel="${rel}"`).test(tag))
    .map((tag) => /href="([^"]*)"/.exec(tag)?.[1]);
};

describe('the board page names its manifest', () => {
  let server;
  before(async () => {
    server = await startServer(FIXTURE);
  });
  after(() => server?.kill());

  it('serves a manifest named after the served root, relative to itself', async () => {
    const res = await fetchRaw(server.port, '/manifest.webmanifest');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'application/manifest+json');
    const manifest = JSON.parse(res.body);
    assert.equal(manifest.name, 'tiny-garden');
    assert.equal(manifest.short_name, 'tiny-garden');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.some((icon) => icon.type === 'image/png' && icon.sizes === '180x180'));
    assert.ok(manifest.icons.some((icon) => icon.type === 'image/svg+xml'));
  });

  it('serves every icon the manifest names, with its declared type and size', async () => {
    const manifest = JSON.parse((await fetchRaw(server.port, '/manifest.webmanifest')).body);
    for (const icon of manifest.icons) {
      assert.ok(!icon.src.startsWith('/'), `${icon.src} is relative`);
      const src = new URL(icon.src, `http://localhost:${server.port}/manifest.webmanifest`).pathname;
      const res = await fetchBytes(server.port, src);
      assert.equal(res.status, 200, src);
      assert.equal(res.headers['content-type'], icon.type, src);
      if (icon.type === 'image/png') {
        assert.deepEqual(res.body.subarray(0, 8), PNG_SIGNATURE, `${src} starts with the PNG signature`);
        assert.equal(res.body.subarray(12, 16).toString('ascii'), 'IHDR');
        const [w, h] = icon.sizes.split('x').map(Number);
        assert.equal(res.body.readUInt32BE(16), w, `${src} width`);
        assert.equal(res.body.readUInt32BE(20), h, `${src} height`);
      } else {
        assert.match(res.body.toString('utf8'), /^<svg /);
      }
    }
  });

  it('links the manifest and the touch icon by relative path in the page head', async () => {
    const page = await fetchRaw(server.port, '/');
    assert.equal(page.status, 200);
    const manifests = linkHrefs(page.body, 'manifest');
    const touchIcons = linkHrefs(page.body, 'apple-touch-icon');
    assert.deepEqual(manifests, ['manifest.webmanifest']);
    assert.equal(touchIcons.length, 1);
    assert.ok(!touchIcons[0].startsWith('/'), `${touchIcons[0]} is relative`);
    const icon = await fetchBytes(server.port, `/${touchIcons[0]}`);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers['content-type'], 'image/png');
  });

  it('answers a foreign Origin and Host as it answers /api/board', async () => {
    const foreign = { Origin: 'http://evil.example', Host: `evil.example:${server.port}` };
    const board = await request(server.port, { path: '/api/board', headers: foreign });
    for (const route of ['/manifest.webmanifest', '/icon.svg', '/icon-180.png']) {
      const res = await request(server.port, { path: route, headers: foreign });
      assert.equal(res.status, board.status, route);
    }
  });

  it('refuses a POST to each route with 405', async () => {
    for (const route of ['/manifest.webmanifest', '/icon.svg', '/icon-180.png', '/icon-192.png', '/icon-512.png']) {
      const res = await request(server.port, { method: 'POST', path: route, body: '{}' });
      assert.equal(res.status, 405, route);
    }
  });
});
