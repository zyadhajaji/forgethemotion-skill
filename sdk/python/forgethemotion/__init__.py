"""Forge the Motion SDK for Python (3.8+, standard library only).

Retries 429/5xx/network errors with backoff (honouring retry-after), sends an Idempotency-Key on paid creates,
auto-paginates lists, streams job events (Server-Sent Events) and verifies webhook signatures.
"""
import hashlib
import hmac
import json
import os
import random
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

__version__ = "1.0.0"
__all__ = [
    "ForgeTheMotion", "verify_webhook", "ForgeError", "APIConnectionError", "AuthenticationError", "InsufficientCreditsError",
    "PermissionError_", "NotFoundError", "ConflictError", "RateLimitError", "InvalidRequestError", "OverloadedError", "JobFailedError",
]


class ForgeError(Exception):
    def __init__(self, message, status=None, type=None, code=None, param=None, request_id=None):
        super().__init__(message)
        self.message, self.status, self.type, self.code, self.param, self.request_id = message, status, type, code, param, request_id


class APIConnectionError(ForgeError): pass
class AuthenticationError(ForgeError): pass
class InsufficientCreditsError(ForgeError): pass
class PermissionError_(ForgeError): pass  # trailing underscore: avoids shadowing Python's built-in PermissionError
class NotFoundError(ForgeError): pass
class ConflictError(ForgeError): pass
class RateLimitError(ForgeError): pass
class InvalidRequestError(ForgeError): pass
class OverloadedError(ForgeError): pass
class JobFailedError(ForgeError): pass


_ERRORS = {400: InvalidRequestError, 401: AuthenticationError, 402: InsufficientCreditsError, 403: PermissionError_, 404: NotFoundError,
           409: ConflictError, 429: RateLimitError, 503: OverloadedError}


class _Sites:
    def __init__(self, c): self._c = c

    def create(self, idempotency_key=None, **params):
        """Start a generation (or a variation with fromSlug=...). Returns a Job dict."""
        return self._c._request("POST", "/v1/sites", params, idempotency_key=idempotency_key or str(uuid.uuid4()))

    def create_and_wait(self, timeout=1800, idempotency_key=None, **params):
        """Start a generation and block until it finishes. Raises JobFailedError if it fails (you are not charged)."""
        return self._c.jobs.wait(self.create(idempotency_key=idempotency_key, **params)["id"], timeout=timeout)

    def retrieve(self, slug): return self._c._request("GET", f"/v1/sites/{urllib.parse.quote(slug)}")

    def list(self, limit=None):
        """Iterate over every site, newest first, fetching pages as needed."""
        return self._c._paginate("/v1/sites", limit)

    def download(self, slug):
        """Zip of the site's static files, as bytes."""
        return self._c._raw("GET", f"/v1/sites/{urllib.parse.quote(slug)}/download").read()

    def improve(self, slug, passes=2, idempotency_key=None, **params):
        return self._c._request("POST", f"/v1/sites/{urllib.parse.quote(slug)}/improve", {"passes": passes, **params},
                                idempotency_key=idempotency_key or str(uuid.uuid4()))


class _Jobs:
    def __init__(self, c): self._c = c

    def retrieve(self, job_id): return self._c._request("GET", f"/v1/jobs/{job_id}")

    def list(self, limit=None): return self._c._paginate("/v1/jobs", limit)

    def stream(self, job_id):
        """Yield job events: job.created, job.stage, job.progress, job.warning, job.usage, then job.succeeded or job.failed."""
        res = self._c._raw("GET", f"/v1/jobs/{job_id}/events", accept="text/event-stream", timeout=None)
        data = []
        for raw in res:
            line = raw.decode("utf-8").rstrip("\r\n")
            if line.startswith("data:"):
                data.append(line[5:].strip())
            elif line == "" and data:
                yield json.loads("\n".join(data))
                data = []

    def wait(self, job_id, timeout=1800):
        deadline = time.time() + timeout
        try:
            for ev in self.stream(job_id):
                if ev["type"] == "job.succeeded":
                    return ev["job"]
                if ev["type"] == "job.failed":
                    raise JobFailedError((ev.get("job") or {}).get("error", {}).get("message", "The job failed."), type="job_error")
        except JobFailedError:
            raise
        except Exception:
            pass  # fall back to polling
        while time.time() < deadline:
            job = self.retrieve(job_id)
            if job["status"] == "succeeded":
                return job
            if job["status"] == "failed":
                raise JobFailedError((job.get("error") or {}).get("message", "The job failed."), type="job_error")
            time.sleep(5)
        raise ForgeError(f"Timed out waiting for {job_id}.")


class _WebhookEndpoints:
    def __init__(self, c): self._c = c
    def create(self, url, events=None): return self._c._request("POST", "/v1/webhook_endpoints", {"url": url, **({"events": events} if events else {})})
    def list(self): return self._c._request("GET", "/v1/webhook_endpoints")
    def delete(self, endpoint_id): return self._c._request("DELETE", f"/v1/webhook_endpoints/{endpoint_id}")


class ForgeTheMotion:
    def __init__(self, api_key=None, base_url=None, max_retries=2, timeout=60):
        self.api_key = api_key or os.environ.get("FTM_API_KEY")
        if not self.api_key:
            raise ForgeError("Missing API key. Pass api_key=... or set FTM_API_KEY.")
        self.base_url = (base_url or os.environ.get("FTM_API_URL") or "https://forgethemotion.com").rstrip("/")
        self.max_retries, self.timeout = max_retries, timeout
        self.sites, self.jobs, self.webhook_endpoints = _Sites(self), _Jobs(self), _WebhookEndpoints(self)

    def account(self): return self._request("GET", "/v1/me")

    def estimate(self, **params): return self._request("POST", "/v1/estimate", params)

    def _raw(self, method, path, body=None, idempotency_key=None, accept=None, timeout="default"):
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Authorization": f"Bearer {self.api_key}", "User-Agent": f"forgethemotion-python/{__version__}"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        if accept:
            headers["Accept"] = accept
        attempt = 0
        while True:
            req = urllib.request.Request(self.base_url + path, data=data, method=method, headers=headers)
            try:
                return urllib.request.urlopen(req, timeout=self.timeout if timeout == "default" else timeout)
            except urllib.error.HTTPError as e:
                try:
                    payload = json.loads(e.read().decode() or "{}")
                except ValueError:
                    payload = {}
                err = payload.get("error") or {}
                retryable = e.code in (429, 409) or e.code >= 500
                if retryable and attempt < self.max_retries and err.get("code") != "idempotency_key_reused":
                    attempt += 1
                    wait = float(e.headers.get("retry-after") or 0) or 0.5 * 2 ** attempt
                    time.sleep(wait + random.random() * 0.25)
                    continue
                cls = _ERRORS.get(e.code, ForgeError)
                raise cls(err.get("message") or f"HTTP {e.code}", status=e.code, type=err.get("type"), code=err.get("code"),
                          param=err.get("param"), request_id=payload.get("request_id") or e.headers.get("request-id")) from None
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                if attempt < self.max_retries:
                    attempt += 1
                    time.sleep(0.5 * 2 ** attempt)
                    continue
                raise APIConnectionError(f"Could not reach {self.base_url}: {e}") from None

    def _request(self, method, path, body=None, idempotency_key=None):
        with self._raw(method, path, body, idempotency_key=idempotency_key) as res:
            return json.loads(res.read().decode())

    def _paginate(self, path, limit=None):
        params = {"limit": limit} if limit else {}
        while True:
            page = self._request("GET", f"{path}?{urllib.parse.urlencode(params)}")
            yield from page["data"]
            if not page.get("has_more"):
                return
            params["after"] = page["last_id"]


def verify_webhook(raw_body, signature_header, secret, tolerance=300):
    """Verify a webhook delivery and return the parsed event. Raises ForgeError if the signature is invalid or stale."""
    if isinstance(raw_body, bytes):
        raw_body = raw_body.decode("utf-8")
    parts = dict(p.split("=", 1) for p in (signature_header or "").split(",") if "=" in p)
    t = parts.get("t")
    sigs = [p.split("=", 1)[1] for p in (signature_header or "").split(",") if p.startswith("v1=")]
    if not t or not sigs:
        raise ForgeError("Missing or malformed ftm-signature header.")
    if abs(time.time() - int(t)) > tolerance:
        raise ForgeError("Webhook timestamp is outside the tolerance window.")
    expected = hmac.new(secret.encode(), f"{t}.{raw_body}".encode(), hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(s, expected) for s in sigs):
        raise ForgeError("Webhook signature does not match.")
    return json.loads(raw_body)
