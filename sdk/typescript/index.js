// Forge the Motion SDK for JavaScript/TypeScript (Node 18+ or any runtime with fetch). No dependencies.
// Retries 429/5xx/network errors with backoff (honouring retry-after), sends an Idempotency-Key on paid creates,
// auto-paginates lists, streams job events (SSE) and verifies webhook signatures.

const VERSION = '1.0.0';

export class ForgeError extends Error {
  constructor(message, { status, type, code, param, requestId } = {}) {
    super(message);
    this.name = 'ForgeError';
    Object.assign(this, { status, type, code, param, requestId });
  }
}
export class APIConnectionError extends ForgeError { name = 'APIConnectionError'; }
export class AuthenticationError extends ForgeError { name = 'AuthenticationError'; }
export class InsufficientCreditsError extends ForgeError { name = 'InsufficientCreditsError'; }
export class PermissionError extends ForgeError { name = 'PermissionError'; }
export class NotFoundError extends ForgeError { name = 'NotFoundError'; }
export class ConflictError extends ForgeError { name = 'ConflictError'; }
export class RateLimitError extends ForgeError { name = 'RateLimitError'; }
export class InvalidRequestError extends ForgeError { name = 'InvalidRequestError'; }
export class OverloadedError extends ForgeError { name = 'OverloadedError'; }
export class JobFailedError extends ForgeError { name = 'JobFailedError'; }

const ERRORS = { 400: InvalidRequestError, 401: AuthenticationError, 402: InsufficientCreditsError, 403: PermissionError, 404: NotFoundError, 409: ConflictError, 429: RateLimitError, 503: OverloadedError };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export class ForgeTheMotion {
  /**
   * @param {{ apiKey?: string, baseURL?: string, maxRetries?: number, timeout?: number, fetch?: typeof fetch }} [options]
   */
  constructor(options = {}) {
    const env = globalThis.process?.env || {};
    this.apiKey = options.apiKey ?? env.FTM_API_KEY;
    if (!this.apiKey) throw new ForgeError('Missing API key. Pass { apiKey } or set FTM_API_KEY.');
    this.baseURL = (options.baseURL ?? env.FTM_API_URL ?? 'https://forgethemotion.com').replace(/\/$/, '');
    this.maxRetries = options.maxRetries ?? 2;
    this.timeout = options.timeout ?? 60_000;
    this._fetch = options.fetch ?? globalThis.fetch.bind(globalThis);

    const c = this;
    this.sites = {
      /** Starts a generation (or a variation with fromSlug). Resolves to a Job. */
      create: (params, opts = {}) => c._request('POST', '/v1/sites', params, { idempotencyKey: opts.idempotencyKey ?? uuid() }),
      /** Starts a generation and waits until it finishes. Throws JobFailedError if it fails (you are not charged). */
      createAndWait: async (params, opts = {}) => c.jobs.wait((await c.sites.create(params, opts)).id, opts),
      retrieve: (slug) => c._request('GET', `/v1/sites/${encodeURIComponent(slug)}`),
      /** Async-iterable page. `for await (const site of client.sites.list())` walks every page. */
      list: (params = {}) => c._list('/v1/sites', params),
      /** Zip of the site's static files as a Uint8Array. */
      download: async (slug) => new Uint8Array(await (await c._raw('GET', `/v1/sites/${encodeURIComponent(slug)}/download`)).arrayBuffer()),
      improve: (slug, params = {}, opts = {}) => c._request('POST', `/v1/sites/${encodeURIComponent(slug)}/improve`, params, { idempotencyKey: opts.idempotencyKey ?? uuid() }),
    };
    this.jobs = {
      retrieve: (id) => c._request('GET', `/v1/jobs/${id}`),
      list: (params = {}) => c._list('/v1/jobs', params),
      /** Async iterator of job events: job.created, job.stage, job.progress, job.warning, job.usage, job.succeeded | job.failed. */
      stream: (id) => c._stream(`/v1/jobs/${id}/events`),
      /** Waits for a job by following its event stream, falling back to polling. */
      wait: async (id, { timeout = 30 * 60_000 } = {}) => {
        const deadline = Date.now() + timeout;
        try {
          for await (const ev of c._stream(`/v1/jobs/${id}/events`)) {
            if (ev.type === 'job.succeeded') return ev.job;
            if (ev.type === 'job.failed') throw new JobFailedError(ev.job?.error?.message || 'The job failed.', { type: 'job_error' });
            if (Date.now() > deadline) break;
          }
        } catch (e) { if (e instanceof JobFailedError) throw e; }
        while (Date.now() < deadline) {
          const job = await c.jobs.retrieve(id);
          if (job.status === 'succeeded') return job;
          if (job.status === 'failed') throw new JobFailedError(job.error?.message || 'The job failed.', { type: 'job_error' });
          await sleep(5000);
        }
        throw new ForgeError(`Timed out waiting for ${id}.`);
      },
    };
    this.webhookEndpoints = {
      create: (params) => c._request('POST', '/v1/webhook_endpoints', params),
      list: () => c._request('GET', '/v1/webhook_endpoints'),
      del: (id) => c._request('DELETE', `/v1/webhook_endpoints/${id}`),
    };
  }

  account() { return this._request('GET', '/v1/me'); }
  estimate(params) { return this._request('POST', '/v1/estimate', params); }

  async _raw(method, path, body, { idempotencyKey, accept } = {}) {
    let attempt = 0;
    for (;;) {
      let res;
      try {
        res = await this._fetch(this.baseURL + path, {
          method,
          headers: {
            Authorization: `Bearer ${this.apiKey}`, 'User-Agent': `forgethemotion-js/${VERSION}`,
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            ...(accept ? { Accept: accept } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: accept ? undefined : AbortSignal.timeout(this.timeout),
        });
      } catch (e) {
        if (attempt++ < this.maxRetries) { await sleep(500 * 2 ** attempt); continue; }
        throw new APIConnectionError(`Could not reach ${this.baseURL}: ${e.message}`);
      }
      if (res.ok) return res;
      const retryable = res.status === 429 || res.status === 409 || res.status >= 500;
      const data = await res.json().catch(() => ({}));
      const err = data.error || {};
      const retryAfter = Number(res.headers.get('retry-after'));
      const canRetry = retryable && attempt < this.maxRetries && !(res.status === 409 && err.code === 'idempotency_key_reused');
      if (canRetry) { attempt++; await sleep((retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt) + Math.random() * 250); continue; }
      const Cls = ERRORS[res.status] || ForgeError;
      throw new Cls(err.message || `HTTP ${res.status}`, { status: res.status, type: err.type, code: err.code, param: err.param, requestId: data.request_id || res.headers.get('request-id') });
    }
  }

  async _request(method, path, body, opts) {
    const res = await this._raw(method, path, body, opts);
    return res.json();
  }

  _list(path, params) {
    const c = this;
    const first = c._request('GET', `${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null))}`);
    return {
      then: (a, b) => first.then(a, b),
      async *[Symbol.asyncIterator]() {
        let page = await first;
        for (;;) {
          yield* page.data;
          if (!page.has_more) return;
          page = await c._request('GET', `${path}?${new URLSearchParams({ ...params, after: page.last_id })}`);
        }
      },
    };
  }

  async *_stream(path) {
    const res = await this._raw('GET', path, undefined, { accept: 'text/event-stream' });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += value;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
        if (data) yield JSON.parse(data);
      }
    }
  }
}

/** Verifies a webhook and returns the parsed event. Throws if the signature is wrong or older than `tolerance` seconds. */
export async function verifyWebhook(rawBody, signatureHeader, secret, { tolerance = 300 } = {}) {
  const { createHmac, timingSafeEqual } = await import('node:crypto');
  const t = /(?:^|,)t=(\d+)/.exec(signatureHeader || '')?.[1];
  const sigs = [...String(signatureHeader || '').matchAll(/v1=([0-9a-f]+)/g)].map((m) => m[1]);
  if (!t || !sigs.length) throw new ForgeError('Missing or malformed ftm-signature header.');
  if (Math.abs(Date.now() / 1000 - Number(t)) > tolerance) throw new ForgeError('Webhook timestamp is outside the tolerance window.');
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  if (!sigs.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)))) throw new ForgeError('Webhook signature does not match.');
  return JSON.parse(rawBody);
}

export default ForgeTheMotion;
