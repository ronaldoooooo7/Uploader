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
