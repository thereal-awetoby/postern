import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** The built site, served from memory. Whatever is not one of its files is not found. */
export function site(folder: string) {
  const files = new Map<string, { type: string; plain: Buffer; small?: Buffer }>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    const type = TYPES[extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const file = join(entry.parentPath, entry.name);
    const small = existsSync(`${file}.br`) ? readFileSync(`${file}.br`) : undefined;
    files.set(`/${relative(folder, file).split(sep).join('/')}`, { type, plain: readFileSync(file), small });
  }

  /** Answers with the file at this path, or says that there is none. People leave out the end of a page's name. */
  return (path: string, takes: string, response: ServerResponse) => {
    const file = files.get(path === '/' ? '/index.html' : path) ?? files.get(`${path}.html`);
    if (!file) return false;
    const small = /\bbr\b/.test(takes) ? file.small : undefined;
    const body = small ?? file.plain;
    response.writeHead(200, {
      'content-type': file.type,
      'content-length': body.length,
      ...(small && { 'content-encoding': 'br' }),
      vary: 'accept-encoding',
      // The names of these files change whenever they do.
      'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    response.end(body);
    return true;
  };
}
