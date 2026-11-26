# forgethemotion (Python)

```bash
pip install forgethemotion
```

```python
from forgethemotion import ForgeTheMotion, InsufficientCreditsError

client = ForgeTheMotion()  # reads FTM_API_KEY

print(client.estimate(tier="fast")["credits"])
job = client.sites.create_and_wait(prompt="A site for Brasa, a wood-fired grill in Porto.", tier="fast")
print(job["site"]["url"], job["usage"]["output_tokens"], job["usage"]["credits"], job["placeholders"])

# Live progress
started = client.sites.create(prompt="Landing page for a pilates studio in Sydney")
for ev in client.jobs.stream(started["id"]):
    print(ev["type"], ev.get("message", ""))

# Every site, across pages
for site in client.sites.list():
    print(site["id"])

open("site.zip", "wb").write(client.sites.download(job["site"]["id"]))
client.sites.improve(job["site"]["id"], passes=2)
```

Retries, automatic idempotency keys on paid creates, and typed errors (`InsufficientCreditsError`, `RateLimitError`, `AuthenticationError`, `JobFailedError`…) with `status`, `type`, `code` and `request_id`.

### Webhooks

```python
from forgethemotion import verify_webhook
event = verify_webhook(request.body, request.headers["ftm-signature"], os.environ["FTM_WEBHOOK_SECRET"])
```

API reference: https://forgethemotion.com/docs
