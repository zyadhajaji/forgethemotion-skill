# forgethemotion (JavaScript / TypeScript)

```bash
npm install forgethemotion
```

```js
import ForgeTheMotion from 'forgethemotion';

const client = new ForgeTheMotion(); // reads FTM_API_KEY

const { credits } = await client.estimate({ tier: 'fast' });
const job = await client.sites.createAndWait({ prompt: 'A site for Brasa, a wood-fired grill in Porto.', tier: 'fast' });
console.log(job.site.url, job.usage.output_tokens, job.usage.credits, job.placeholders);

// Live progress
const started = await client.sites.create({ prompt: 'Landing page for a pilates studio in Sydney' });
for await (const ev of client.jobs.stream(started.id)) console.log(ev.type, ev.message ?? '');

// Every site, across pages
for await (const site of client.sites.list()) console.log(site.id);

// Download and improve
const zip = await client.sites.download(job.site.id);
await client.sites.improve(job.site.id, { passes: 2 });
```

- Retries `429`, `5xx` and network errors with backoff (honours `retry-after`).
- Paid creates send an `Idempotency-Key` automatically, reused across retries, so a retry never starts a second paid run.
- Errors are typed: `InsufficientCreditsError`, `RateLimitError`, `AuthenticationError`, `JobFailedError`… each with `status`, `type`, `code` and `requestId`.

### Webhooks

```js
import { verifyWebhook } from 'forgethemotion';
const event = await verifyWebhook(rawBody, req.headers['ftm-signature'], process.env.FTM_WEBHOOK_SECRET);
if (event.type === 'job.succeeded') console.log(event.data.object.site.url);
```

API reference: https://forgethemotion.com/docs · OpenAPI: https://forgethemotion.com/openapi.json
