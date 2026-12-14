from pathlib import Path

import pytest
from django.core.exceptions import ImproperlyConfigured

from config.env import env_bool, env_float, env_int, env_list, env_str


@pytest.mark.parametrize("parser, raw, expected", [
    (env_bool, " ON ", True), (env_bool, "no", False),
    (env_int, " 0 ", 0), (env_float, "0.25", 0.25),
    (env_list, " bin, ,csv, ", ["bin", "csv"]),
])
def test_typed_environment_values(monkeypatch, parser, raw, expected):
    monkeypatch.setenv("TEST_CONFIG_VALUE", raw)
    assert parser("TEST_CONFIG_VALUE", None) == expected


@pytest.mark.parametrize("parser", [env_bool, env_int, env_float])
def test_invalid_configuration_names_the_setting(monkeypatch, parser):
    monkeypatch.setenv("TEST_CONFIG_VALUE", "unrecognized")
    with pytest.raises(ImproperlyConfigured, match="TEST_CONFIG_VALUE"):
        parser("TEST_CONFIG_VALUE", 1)


def test_blank_and_missing_required_values_and_independent_list_defaults(monkeypatch):
    for blank in ("  ", None):
        if blank is None:
            monkeypatch.delenv("TEST_CONFIG_VALUE", raising=False)
        else:
            monkeypatch.setenv("TEST_CONFIG_VALUE", blank)
        with pytest.raises(ImproperlyConfigured, match="TEST_CONFIG_VALUE"):
            env_str("TEST_CONFIG_VALUE")
        default = ["csv"]
        env_list("TEST_CONFIG_VALUE", default).append("txt")
        assert default == ["csv"]


def test_repo_uses_env_local_and_env_docker_never_dot_env():
    repo_root = Path(__file__).resolve().parents[3]
    settings_source = (repo_root / "backend" / "config" / "settings.py").read_text(encoding="utf-8")
    assert 'REPO_ROOT / ".env.local"' in settings_source
    assert 'REPO_ROOT / ".env"' not in settings_source

    makefile_source = (repo_root / "Makefile").read_text(encoding="utf-8")
    assert "ENV_LOCAL := .env.local" in makefile_source
    assert "ENV_DOCKER := .env.docker" in makefile_source
    dev_env_line = next(line for line in makefile_source.splitlines() if line.startswith("DEV_ENV ="))
    assert "MINIO_PUBLIC_ENDPOINT=" not in dev_env_line

    compose_source = (repo_root / "docker-compose.yml").read_text(encoding="utf-8")
    assert "env_file: .env.docker" in compose_source
