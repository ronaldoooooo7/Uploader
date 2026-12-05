"""Print-only diagnostics for outbound integration calls.

Nothing is written to a file or database: each external HTTP call prints one line to stdout
so `runserver` / `worker` consoles show what was sent and what came back. Secrets are never
printed — headers are not included, and credential-like keys/query parameters are redacted.
"""

import json
from datetime import datetime, timezone
from urllib.parse import parse_qsl, quote, urlsplit, urlunsplit

MAX_BODY = 500
SECRET_KEYS = {"password", "api_key", "apikey", "x-api-key", "token", "secret", "authorization"}


def _redact(value):
    if isinstance(value, dict):
        return {
            key: ("***" if str(key).lower() in SECRET_KEYS else _redact(item))
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact(item) for item in value]
    return value


def _body(value):
    if value is None or value == b"":
        return ""
    if isinstance(value, bytes):
        text = value.decode("utf-8", "replace")
        try:
            value = json.loads(text)
        except ValueError:
            text = text.replace("\n", " ")
            return text[:MAX_BODY] + ("...<truncated>" if len(text) > MAX_BODY else "")
    if isinstance(value, (dict, list)):
        text = json.dumps(_redact(value), ensure_ascii=False, default=str)
    else:
        text = str(value)
    text = text.replace("\n", " ")
    return text[:MAX_BODY] + ("...<truncated>" if len(text) > MAX_BODY else "")


def _url(url):
    parts = urlsplit(url)
    if not parts.query:
        return url
    query = "&".join(
        f"{quote(key)}={'***' if key.lower() in SECRET_KEYS else quote(value)}"
        for key, value in parse_qsl(parts.query, keep_blank_values=True)
    )
    return urlunsplit((parts.scheme, parts.netloc, parts.path, query, parts.fragment))


def print_api_call(service, method, url, *, status=None, duration_ms=None,
                   request_body=None, response_body=None, error=None):
    """Print one structured line for an outbound HTTP call (no persistence)."""
    stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    fields = [stamp, f"service={service}", f"method={method}", f"url={_url(url)}"]
    if status is not None:
        fields.append(f"status={status}")
    if duration_ms is not None:
        fields.append(f"duration_ms={duration_ms}")
    if request_body not in (None, ""):
        fields.append("request=" + _body(request_body))
    if response_body not in (None, ""):
        fields.append("response=" + _body(response_body))
    if error:
        fields.append("error=" + _body(error))
    print(" ".join(fields), flush=True)
