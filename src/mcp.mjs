// SPDX-License-Identifier: GPL-3.0-or-later
import { randomUUID } from 'node:crypto';
import { mkdir, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const point = {
  type: 'array', minItems: 2, maxItems: 2,
  items: { type: 'number', minimum: -1e12, maximum: 1e12 },
};
const tools = [
  {
    name: 'drawing_info',
    description: 'Read the filename, layer names, and entity count of the active RCad drawing.',
    inputSchema: { type: 'object', additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'list_entities',
    description: 'List entities in the active drawing block, including bounds and line or circle measurements. Pass nextAfterId as afterId for the next page.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        afterId: { type: 'integer', minimum: -1 },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'add_line',
    description: 'Add one undoable line in the active document, block, and layer, in drawing units.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { start: point, end: point }, required: ['start', 'end'],
    },
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'move_entity',
    description: 'Move one entity by a relative XY offset in drawing units. The edit can be undone in RCad.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { id: { type: 'integer', minimum: 0 }, offset: point },
      required: ['id', 'offset'],
    },
    annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'add_circle',
    description: 'Add one undoable circle in the active document, block, and layer, in drawing units.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { center: point, radius: { type: 'number', exclusiveMinimum: 1e-9, maximum: 1e12 } },
      required: ['center', 'radius'],
    },
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

const windows = process.platform === 'win32';
const directory = windows
  ? process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'RCad', 'mcp-v1')
  : join(tmpdir(), 'rcad-mcp-v1');
const supportedVersions = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);

async function callDrawing(name, args) {
  if (!directory) throw new Error('Windows LOCALAPPDATA is required to connect to RCad.');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const directoryInfo = await lstat(directory);
  // LOCALAPPDATA is scoped to the Windows user. POSIX systems can also check mode and owner.
  const unsafe = !directoryInfo.isDirectory() || (!windows &&
    (directoryInfo.uid !== process.getuid() || (directoryInfo.mode & 0o077) !== 0));
  const unsafeParent = windows && !(await lstat(join(directory, '..'))).isDirectory();
  if (unsafe || unsafeParent) throw new Error('The RCad MCP directory must be a private directory.');


  const id = randomUUID();
  const temporaryPath = join(directory, id + '.pending');
  const requestPath = join(directory, id + '.request');
  const replyPath = join(directory, id + '.reply');
  const queuedAt = Date.now();
  const expires = queuedAt + 4500;

  try {
    const payload = JSON.stringify({ name, arguments: args, queuedAt, expires });
    if (Buffer.byteLength(payload) > 65536) throw new Error('RCad request is too large.');
    await writeFile(temporaryPath, payload, { flag: 'wx', mode: 0o600 });
    await rename(temporaryPath, requestPath);
    for (;;) {
      try {
        return JSON.parse(await readFile(replyPath, 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (Date.now() > expires + 500) {
        const queued = await lstat(requestPath).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        throw new Error(queued
          ? 'RCad is unavailable. Open RCad and click Start MCP.'
          : 'RCad claimed the request but its reply timed out. Inspect the drawing before retrying an edit.');
      }
      await delay(75);
    }
  } finally {
    await Promise.allSettled([temporaryPath, requestPath, replyPath].map(path => rm(path, { force: true })));
  }
}

function result(id, value) {
  return { jsonrpc: '2.0', id, result: value };
}

function failure(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function dispatch(message) {
  if (message?.jsonrpc !== '2.0' || typeof message?.method !== 'string') {
    return failure(message?.id ?? null, -32600, 'Invalid request.');
  }
  if (message.id === undefined) return undefined;
  const { id, method, params } = message;
  switch (method) {
    case 'initialize':
      return result(id, {
        protocolVersion: supportedVersions.has(params?.protocolVersion) ? params.protocolVersion : '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: { name: 'rcad', title: 'RCad', version: '0.1.0' },
      });
    case 'ping':
      return result(id, {});
    case 'tools/list':
      return result(id, { tools });
    case 'tools/call': {
      if (!tools.some(tool => tool.name === params?.name)) {
        return failure(id, -32602, 'Unknown RCad tool.');
      }
      const args = params.arguments ?? {};
      if (typeof args !== 'object' || Array.isArray(args)) {
        return failure(id, -32602, 'Tool arguments must be an object.');
      }
      try {
        const reply = await callDrawing(params.name, args);
        return result(id, reply.ok
          ? { content: [{ type: 'text', text: JSON.stringify(reply.data) }], structuredContent: reply.data }
          : { content: [{ type: 'text', text: reply.message }], isError: true });
      } catch (error) {
        return result(id, { content: [{ type: 'text', text: error.message }], isError: true });
      }
    }
    default:
      return failure(id, -32601, 'Method not found.');
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  let reply;
  try {
    reply = await dispatch(JSON.parse(line));
  } catch (error) {
    reply = failure(null, error instanceof SyntaxError ? -32700 : -32603, 'Unable to process request.');
  }
  if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
}
