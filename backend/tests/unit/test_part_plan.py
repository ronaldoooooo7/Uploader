from datetime import datetime, timezone

import pytest

from tests.conftest import GIB, MIB, TIB
from uploads import errors
from uploads.services import S3_MAX_PART, S3_MAX_PARTS, build_object_key, plan_parts


def test_small_file_is_one_part():
    assert plan_parts(1, min_part_mb=16) == (16 * MIB, 1)


def test_uses_configured_minimum():
    assert plan_parts(100 * MIB, min_part_mb=16) == (16 * MIB, 7)


def test_minimum_part_is_never_below_s3_minimum():
    part_size, _ = plan_parts(100 * MIB, min_part_mb=1)
    assert part_size == 5 * MIB


def test_one_tebibyte_fits_in_10000_parts():
    part_size, total = plan_parts(TIB, min_part_mb=16)
    assert part_size == 105 * MIB
    assert total <= S3_MAX_PARTS
    assert part_size * total >= TIB


def test_largest_possible_file():
    size = S3_MAX_PART * S3_MAX_PARTS
    assert plan_parts(size, min_part_mb=16) == (5 * GIB, 10_000)


def test_too_large_file_is_rejected():
    with pytest.raises(errors.FileTooLarge):
        plan_parts(S3_MAX_PART * S3_MAX_PARTS + 1, min_part_mb=16)


@pytest.mark.parametrize(
    "filename, expected_name",
    [("report.csv", "report.csv"), ("C:\\dir\\a.bin", "a.bin"), ("../x/y.txt", "y.txt"), ("  ", "file")],
)
def test_object_key_uses_safe_base_name(filename, expected_name):
    now = datetime(2026, 11, 7, tzinfo=timezone.utc)
    key = build_object_key("abc", filename, now)
    assert key == f"2026/11/07/abc/{expected_name}"
