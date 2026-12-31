import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { zcashTool } from '../src/tool.ts';
import { Zcash } from '../src/zcash.ts';

test('the Zcash tool is fetched once, for this kind of machine', async (t) => {
  const asked: string[] = [];
  const builds = createServer(({ url = '' }, answer) => {
    asked.push(url);
    if (url.startsWith('/none')) answer.statusCode = 404;
    answer.end(gzipSync('#!/bin/sh\necho hello'));
  }).listen(0);
  const folder = mkdtempSync(join(tmpdir(), 'postern-')) + sep;
  const { PATH } = process.env;
  t.after(() => {
    process.env.PATH = PATH;
    builds.close();
    rmSync(folder, { recursive: true });
  });
  const from = `http://127.0.0.1:${(builds.address() as AddressInfo).port}`;

  // Nothing on this machine may answer to that name.
  process.env.PATH = '';
  const file = await zcashTool(folder, from);
  assert.equal(await zcashTool(folder, from), file);
  assert.deepEqual(asked, [`/zcash-devtool-${process.platform}-${process.arch}.gz`]);
  process.env.PATH = PATH;
  assert.equal(execFileSync(file, { encoding: 'utf8' }), 'hello\n');

  rmSync(file);
  process.env.PATH = '';
  await assert.rejects(zcashTool(folder, `${from}/none`), /no build of zcash-devtool/);
});

test('the desk waits while the tool writes to the wallet', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'postern-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'data.sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE blocks (height INTEGER); INSERT INTO blocks VALUES (7)');
  db.close();
  // Another program writes for half a second, and says when it has begun.
  const tool = spawn(process.execPath, ['--no-warnings', '-e', `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]); db.exec('BEGIN EXCLUSIVE; INSERT INTO blocks VALUES (8)'); console.log('writing'); setTimeout(() => db.exec('COMMIT'), 500)`, file]);
  await once(tool.stdout, 'data');
  assert.equal(new Zcash({ dir, words: '', birthday: 0, server: '' }).height(), 8);
});
