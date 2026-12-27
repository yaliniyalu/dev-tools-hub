#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

const host = '127.0.0.1';
const { values } = parseArgs({ options: { port: { type: 'string' } } });
const port = Number(values.port ?? 3006);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('--port must be an integer from 1 to 65535');
}

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
].map(async ([path, file, type]) => [path, {
  type,
  body: await readFile(new URL(`./public/${file}`, import.meta.url)),
}])));
const channels = new Map([['/api/sms', 'sms'], ['/api/push', 'push']]);
const messages = [];
const capacity = 100;
const maxBytes = 16 * 1024;
const inboxVersion = Date.now();
let sequence = 0;

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function methodNotAllowed(response, method) {
  response.setHeader('Allow', method);
  json(response, 405, { error: `Use ${method} for this endpoint.` });
}

async function capture(request, response, channel) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    request.resume();
    json(response, 415, { error: 'Send Content-Type: application/json.' });
    return;
  }

  const chunks = [];
  let size = 0;
  // Keep the stream open long enough to return a JSON error for oversized requests.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      response.setHeader('Connection', 'close');
      json(response, 413, { error: 'Request body exceeds 16 KiB.' });
      return;
    }
    chunks.push(chunk);
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    json(response, 400, { error: 'Request body must be valid JSON.' });
    return;
  }

  const fields = channel === 'sms' ? ['to', 'body'] : ['to', 'title', 'body'];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      fields.some((field) => typeof payload[field] !== 'string' || !payload[field].trim())) {
    json(response, 400, { error: `Provide non-empty strings for ${fields.join(', ')}.` });
    return;
  }

  const message = { id: ++sequence, channel, receivedAt: new Date().toISOString(), payload };
  messages.unshift(message);
  if (messages.length > capacity) messages.pop();
  json(response, 202, { id: message.id, status: 'captured' });
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");

  const requestHost = request.headers.host;
  const origin = request.headers.origin;
  if (![`${host}:${port}`, `localhost:${port}`].includes(requestHost?.toLowerCase()) ||
      (origin && origin !== `http://${requestHost}`)) {
    request.resume();
    json(response, 403, { error: 'Use the local gateway address.' });
    return;
  }

  const path = request.url.split('?')[0];
  try {
    const asset = assets.get(path);
    if (asset) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET');
      response.writeHead(200, { 'Content-Type': asset.type });
      response.end(asset.body);
      return;
    }

    if (path === '/api/messages') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET');
      const etag = `"${inboxVersion}-${sequence}"`;
      response.setHeader('ETag', etag);
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304).end();
      } else {
        json(response, 200, { messages });
      }
      return;
    }

    const channel = channels.get(path);
    if (channel) {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST');
      await capture(request, response, channel);
      return;
    }

    json(response, 404, { error: 'Route not found.' });
  } catch (error) {
    if (request.aborted || response.destroyed) return;
    console.error(error);
    if (!response.headersSent) json(response, 500, { error: 'Unable to handle the request.' });
    else response.destroy();
  }
});

server.listen(port, host, () => console.log(`Fake Notification Gateway: http://${host}:${port}`));
