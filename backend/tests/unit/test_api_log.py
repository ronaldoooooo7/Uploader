"""Print-only outbound API diagnostics: format, redaction and no persistence."""

from core.api_log import print_api_call


def test_api_call_line_prints_and_redacts_secrets(capsys):
    print_api_call(
        "engine",
        "POST",
        "http://engine.local/api/endpoints/?api_key=topsecret&page=1",
        status=201,
        duration_ms=42,
        request_body={"path": "/login", "password": "s3cret"},
        response_body={"id": 7},
    )
    line = capsys.readouterr().out
    assert "service=engine" in line and "method=POST" in line
    assert "status=201" in line and "duration_ms=42" in line
    assert "api_key=***" in line and "page=1" in line
    assert '"password": "***"' in line and '"/login"' in line
    assert "topsecret" not in line and "s3cret" not in line
    assert line.endswith("\n") and line.count("\n") == 1


def test_api_call_line_handles_errors_and_bytes(capsys):
    print_api_call(
        "elastic",
        "GET",
        "http://elastic.local/reader/_search",
        duration_ms=5,
        request_body=b'{"query":{"term":{"password":"hidden"}}}',
        error="MaxRetryError",
    )
    line = capsys.readouterr().out
    assert "service=elastic" in line and "error=MaxRetryError" in line
    assert "hidden" not in line
