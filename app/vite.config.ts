import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { ECHOES, LIVE_NODES, NEAR, NYM, OTHER_NODES, TEST_NODES } from './src/lib/hosts.ts';

const desk = process.env.VITE_DESK;
const asked = ["'self'", ...[...TEST_NODES, ...OTHER_NODES, ...LIVE_NODES, ...ECHOES, NEAR, ...(desk ? [desk] : [])].map((url) => new URL(url).origin)];

const page = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; frame-src 'self'; base-uri 'none'; form-action 'none'";
/**
 * What the browser lets each page do. The app itself cannot connect to anything. Only its hidden
 * frames can, to Nym's list of nodes and to gateways, whose names are not known beforehand. The pages
 * that also work without Nym can ask the services directly.
 */
const rules: Record<string, string> = {
  'index.html': page,
  'app.html': page,
  'road.html': `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; connect-src ${NYM} wss:; base-uri 'none'; form-action 'none'`,
  'direct.html': `${page}; connect-src ${asked.join(' ')}`,
  'proof.html': `${page}; connect-src ${asked.join(' ')}`,
  'quote.html': `${page}; connect-src ${asked.join(' ')}`,
  'report.html': `${page}; connect-src ${NYM} ${asked.join(' ')}`,
};

const policy: Plugin = {
  name: 'policy',
  apply: 'build',
  transformIndexHtml: (_, { path }) => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: rules[path.slice(1)] }, injectTo: 'head-prepend' }],
};

/** What a link to one of the pages shows when someone posts it: its own words, and a picture of the door. */
const card: Plugin = {
  name: 'card',
  apply: 'build',
  transformIndexHtml(html, { path }) {
    if (path === '/road.html') return [];
    const tags = {
      'og:title': /<title>(.*)<\/title>/.exec(html)![1],
      'og:description': /name="description" content="([^"]*)"/.exec(html)![1],
      'og:image': 'https://postern.asgaya.org/card.jpg',
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': 'A small door in a wall stands open, and a payment of 340 USDT is on its way in.',
    };
    const meta = (attrs: Record<string, string>) => ({ tag: 'meta', attrs, injectTo: 'head' as const });
    return [...Object.entries(tags).map(([property, content]) => meta({ property, content })), meta({ name: 'twitter:card', content: 'summary_large_image' })];
  },
};

/** Whoever reads the landing page is likely to open the app next, so the browser may fetch Nym's client meanwhile. */
const ahead: Plugin = {
  name: 'ahead',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (_, { path, bundle = {} }) => {
      const client = Object.values(bundle).find((file) => file.type === 'chunk' && file.facadeModuleId?.endsWith('road.html'));
      return path === '/index.html' && client ? [{ tag: 'link', attrs: { rel: 'prefetch', href: `./${client.fileName}` } }] : [];
    },
  },
};

/** Nym's client is 18 MB, and less than a quarter of that when it is squeezed. The desk sends these files. */
const squeeze: Plugin = {
  name: 'squeeze',
  apply: 'build',
  writeBundle({ dir = '' }, files) {
    for (const name of Object.keys(files).filter((name) => /\.(html|js|css|svg)$/.test(name))) {
      const file = join(dir, name);
      writeFileSync(`${file}.br`, brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 10 } }));
    }
  },
};

// Relative paths, so the build runs from any folder of a site.
export default defineConfig({
  base: './',
  plugins: [react(), policy, card, ahead, squeeze],
  build: { modulePreload: { polyfill: false }, chunkSizeWarningLimit: 20_000, rollupOptions: { input: Object.keys(rules) } },
});
