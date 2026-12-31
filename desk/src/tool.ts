import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { createGunzip } from 'node:zlib';

const NAME = 'zcash-devtool';
const VERSION = '952200c';
const BUILDS = `https://github.com/thereal-awetoby/postern/releases/download/${NAME}-${VERSION}`;

/**
 * Where the command line wallet of the Zcash developers is. If this machine has none, it is fetched
 * once, from the builds that .github/workflows/zcash.yml makes of their source.
 */
export async function zcashTool(folder: string, builds = BUILDS): Promise<string> {
  if (!spawnSync(NAME, ['--help']).error) return NAME;
  const file = join(folder, `${NAME}-${VERSION}`);
  if (existsSync(file)) return file;
  const answer = await fetch(`${builds}/${NAME}-${process.platform}-${process.arch}.gz`);
  if (!answer.ok) throw new Error(`there is no build of ${NAME} for ${process.platform} on ${process.arch}. README.md says how to make one.`);
  await pipeline(Readable.fromWeb(answer.body as ReadableStream), createGunzip(), createWriteStream(`${file}.part`, { mode: 0o755 }));
  renameSync(`${file}.part`, file);
  return file;
}
