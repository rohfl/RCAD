// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtemp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const [bridge, app, script] = process.argv.slice(2);
const windows = process.platform === 'win32';
const temporary = await mkdtemp(join(windows ? tmpdir() : '/tmp', 'rcad-test-'));
const config = join(temporary, 'preferences');
await mkdir(config);
const queue = windows ? join(temporary, 'RCad', 'mcp-v1') : join(temporary, 'rcad-mcp-v1');
const env = { ...process.env, TMPDIR: temporary, ...(windows ? { LOCALAPPDATA: temporary } : {}) };
const client = spawn(process.execPath, [bridge], { env, stdio: ['pipe', 'pipe', 'inherit'] });
const responses = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
const clientExit = once(client, 'exit');
let desktop;
let worker;
let id = 0;

async function request(method, params) {
  client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
  const { value } = await responses.next();
  const reply = JSON.parse(value);
  assert.equal(reply.id, id);
  return reply.result ?? reply.error;
}
async function call(name, args) {
  const result = await request('tools/call', { name, arguments: args });
  assert.notEqual(result.isError, true, result.content[0].text);
  return result.structuredContent;
}

try {
  if (app) {
    await mkdir(queue, { mode: 0o700, recursive: true });
    if (windows) {
      await writeFile(join(queue, 'smoke-manual-start'), '');
    } else {
      await writeFile(join(temporary, 'codex'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$TMPDIR/rcad-registration"\n', {
        mode: 0o700,
      });
    }
    desktop = spawn(app, ['-no-dock-icon', '-platform', 'offscreen', '-locale', 'en', '-no-show',
      '-allow-multiple-instances', '-config', config, '-exec', script], {
      env: { ...env, PATH: windows ? env.PATH : temporary + ':' + env.PATH, XDG_CACHE_HOME: join(temporary, 'cache') },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    for (let attempts = 0; ; attempts++) {
      if ((await readdir(queue)).includes('smoke-ready')) break;
      if (desktop.exitCode !== null || desktop.signalCode !== null || attempts > 200) throw new Error('RCad did not load its scratch drawing.');
      await delay(100);
    }
  } else {
    await mkdir(queue, { mode: 0o700, recursive: true });
    worker = setInterval(async () => {
      for (const name of await readdir(queue)) {
        if (!name.endsWith('.request')) continue;
        const file = join(queue, name);
        const raw = await readFile(file, 'utf8').catch(() => undefined);
        if (!raw) continue;
        clearInterval(worker);
        const request = JSON.parse(raw);
        assert.equal(request.name, 'drawing_info');
        assert.ok(request.expires > Date.now());
        await rm(file);
        const reply = join(queue, name.replace(/\.request$/, '.reply'));
        await writeFile(reply + '.temp', JSON.stringify({ ok: true, data: { entityCount: 0 } }));
        await rename(reply + '.temp', reply);
      }
    }, 20);
  }

  assert.equal((await request('initialize', { protocolVersion: '2025-11-25' })).serverInfo.name, 'rcad');
  assert.equal((await request('tools/list', {})).tools.length, 5);
  assert.equal((await call('drawing_info', {})).entityCount, 0);
  assert.equal((await request('tools/call', { name: 'bad' })).code, -32602);

  if (app) {
    if (!windows) {
      const setup = (await readFile(join(temporary, 'rcad-registration'), 'utf8')).trim().split('\n');
      assert.deepEqual(setup.slice(0, 4), ['mcp', 'add', 'rcad', '--']);
      assert.match(setup[5], /Resources\/rcad-mcp\.mjs$/);
    }
    const line = await call('add_line', { start: [0, 0], end: [3, 4] });
    assert.equal(line.type, 'line');
    assert.equal(line.length, 5);
    const circle = await call('add_circle', { center: [10, 10], radius: 3 });
    assert.equal(circle.type, 'circle');
    assert.equal(circle.radius, 3);
    assert.equal((await call('drawing_info', {})).entityCount, 2);
    const page1 = await call('list_entities', { limit: 1 });
    assert.equal(page1.entities.length, 1);
    const page2 = await call('list_entities', { limit: 1, afterId: page1.nextAfterId });
    assert.equal(page2.entities.length, 1);
    assert.notEqual(page1.entities[0].id, page2.entities[0].id);
    assert.equal(page2.nextAfterId, null);
    assert.equal((await request('tools/call', { name: 'add_circle', arguments: {
      center: [1, 1], radius: -1,
    } })).isError, true);

    const moved = await call('move_entity', { id: line.id, offset: [1, 2] });
    assert.deepEqual(moved.start, [1, 2]);
    await writeFile(join(queue, 'smoke-undo'), '');
    for (let attempts = 0; ; attempts++) {
      if ((await readdir(queue)).includes('smoke-undone')) break;
      if (attempts > 60) throw new Error('Undo did not finish.');
      await delay(100);
    }
    assert.equal((await call('drawing_info', {})).entityCount, 2);
    const afterUndo = await call('list_entities', {});
    assert.deepEqual(afterUndo.entities.find(entry => entry.id === line.id).start, [0, 0]);
    await writeFile(join(queue, 'smoke-save'), '');
    for (let attempts = 0; ; attempts++) {
      const files = await readdir(queue);
      assert.ok(!files.includes('smoke-save-failed'), 'DXF save and reopen failed.');
      if (files.includes('smoke-saved')) break;
      if (attempts > 60) throw new Error('DXF save and reopen did not finish.');
      await delay(100);
    }
    assert.match(await readFile(join(queue, 'smoke.dxf'), 'utf8'), /AC1015/);

    await writeFile(join(queue, 'smoke-stop'), '');
    for (let attempts = 0; !(await readdir(queue)).includes('smoke-stopped'); attempts++) {
      if (attempts > 60) throw new Error('End MCP did not update the toolbar.');
      await delay(100);
    }
    const offline = await request('tools/call', { name: 'drawing_info', arguments: {} });
    assert.match(offline.content[0].text, /Start MCP/);
    assert.equal(offline.isError, true);

    const queuedEdit = request('tools/call', {
      name: 'add_line', arguments: { start: [8, 8], end: [10, 10] },
    });
    for (let attempts = 0; !(await readdir(queue)).some(name => name.endsWith('.request')); attempts++) {
      if (attempts > 30) throw new Error('The stopped-app edit never reached the queue.');
      await delay(20);
    }
    await writeFile(join(queue, 'smoke-start'), '');
    for (let attempts = 0; !(await readdir(queue)).includes('smoke-started'); attempts++) {
      if (attempts > 60) throw new Error('Start MCP did not update the toolbar.');
      await delay(100);
    }
    const rejected = await queuedEdit;
    assert.equal(rejected.isError, true);
    assert.match(rejected.content[0].text, /queued before MCP started/);
    assert.equal((await call('drawing_info', {})).entityCount, 2);
  }
  console.log(app ? 'RCad drawing MCP smoke test passed' : 'MCP stdio and local request/reply smoke test passed');
} finally {
  clearInterval(worker);
  client.stdin.end();
  await clientExit;
  if (desktop && desktop.exitCode === null && desktop.signalCode === null) {
    desktop.kill();
    await once(desktop, 'exit');
  }
  await rm(temporary, { recursive: true, force: true });
}
