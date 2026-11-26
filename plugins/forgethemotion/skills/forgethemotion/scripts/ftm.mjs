#!/usr/bin/env node
// Forge the Motion helper for coding agents. Talks to the public API only; no dependencies (Node 18+).
// Usage: node ftm.mjs <me|estimate|create|wait|download|improve|build> [options]
import { writeFile, mkdir } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const BASE = (process.env.FTM_API_URL || 'https://forgethemotion.com').replace(/\/$/, '');
const KEY = process.env.FTM_API_KEY;

function fail(message, extra = {}) {
  console.log(JSON.stringify({ ok: false, error: message, ...extra }, null, 2));
  process.exit(1);
}
if (!KEY) fail('FTM_API_KEY is not set. Create a key in the Forge the Motion dashboard (API keys) and export it.');

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    if (k.startsWith('no-')) { out[k.slice(3)] = false; continue; }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[k] = true; else { out[k] = next; i++; }
  }
  return out;
}

// Paid creates carry an Idempotency-Key so a retried request never starts a second paid run.
async function call(method, route, body, { idempotent = false } = {}) {
  const res = await fetch(BASE + route, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(idempotent ? { 'Idempotency-Key': randomUUID() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (route.endsWith('/download') && res.ok) return Buffer.from(await res.arrayBuffer());
  const data = await res.json().catch(() => ({}));
  if (!res.ok) fail(data.error?.message || `HTTP ${res.status}`, { status: res.status, type: data.error?.type, code: data.error?.code, request_id: data.request_id });
  return data;
}

function siteBody(o) {
  const body = {};
  if (o.prompt) body.prompt = String(o.prompt);
  if (o.from) body.fromSlug = String(o.from);
  for (const k of ['tier', 'hero', 'niche', 'theme', 'style']) if (o[k]) body[k] = String(o[k]);
  if (o.video) { body.useVideo = true; body.hero = body.hero || 'film'; }
  if (o.images === false) body.useImages = false;
  return body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wait(id) {
  let last = '';
  for (let i = 0; i < 180; i++) {
    const job = await call('GET', `/v1/jobs/${id}`);
    if (job.stage && job.stage !== last) { last = job.stage; console.error(`[forge] ${job.stage}`); }
    if (job.status !== 'running') return job;
    await sleep(i < 6 ? 5000 : 10000);
  }
  fail('Timed out waiting for the job. Check it later with: wait ' + id);
}

// Minimal unzip (stored + deflate), enough for the site zips the API returns.
async function unzip(buf, dir) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) fail('Download is not a valid zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = path.resolve(dir);
  const files = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const local = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
    const data = buf.subarray(local, local + size);
    const rel = name.split('/').slice(1).join('/'); // drop the top-level folder
    if (!rel || rel.endsWith('/')) continue;
    const target = path.resolve(root, rel);
    if (!target.startsWith(root + path.sep)) continue; // never write outside the target folder
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, method === 8 ? inflateRawSync(data) : data);
    files.push(rel);
  }
  return files;
}

async function download(slug, dir) {
  const zip = await call('GET', `/v1/sites/${encodeURIComponent(slug)}/download`);
  const files = await unzip(zip, dir || slug);
  return { dir: path.resolve(dir || slug), files: files.length, entry: path.join(path.resolve(dir || slug), 'index.html') };
}

const o = args(process.argv.slice(2));
const [cmd, ...rest] = o._;
const print = (x) => console.log(JSON.stringify(x, null, 2));

switch (cmd) {
  case 'me': print(await call('GET', '/v1/me')); break;
  case 'estimate': print(await call('POST', '/v1/estimate', { ...siteBody(o), ...(o.kind ? { kind: o.kind } : {}) })); break;
  case 'create': {
    if (!o.prompt && !o.from) fail('Pass --prompt "<brief>" (or --from <slug> for a variation).');
    print(await call('POST', '/v1/sites', siteBody(o), { idempotent: true }));
    break;
  }
  case 'wait': { if (!rest[0]) fail('Usage: wait <jobId>'); print({ ok: true, job: await wait(rest[0]) }); break; }
  case 'download': { if (!rest[0]) fail('Usage: download <slug> [dir]'); print({ ok: true, ...(await download(rest[0], rest[1] || o.out)) }); break; }
  case 'improve': {
    if (!rest[0]) fail('Usage: improve <slug> [--passes 2]');
    const job = await call('POST', `/v1/sites/${encodeURIComponent(rest[0])}/improve`, { passes: Number(o.passes) || 2 }, { idempotent: true });
    print({ ok: true, job: o.wait === false ? job : await wait(job.id) });
    break;
  }
  case 'build': {
    if (!o.prompt && !o.from) fail('Pass --prompt "<brief>".');
    const job = await call('POST', '/v1/sites', siteBody(o), { idempotent: true });
    const done = await wait(job.id);
    if (done.status !== 'succeeded') fail(done.error?.message || 'Generation failed (you were not charged).', { job: done.id });
    const files = await download(done.site.id, o.out || 'site');
    print({ ok: true, url: done.site.url, slug: done.site.id, credits: done.usage.credits, tokens: { input: done.usage.input_tokens, output: done.usage.output_tokens }, placeholders: done.placeholders || [], files });
    break;
  }
  default:
    fail('Unknown command. Use: me | estimate | create | wait <jobId> | download <slug> [dir] | improve <slug> | build --prompt "<brief>" [--tier fast|smart|max] [--out dir]');
}
