"""parse_capacity: usable space from the MinIO admin `info` JSON.

The single-drive case mirrors what the strong machine's MinIO reported on 2026-11-07
(backendType Erasure, 1 drive, parity 0, no `standardSCData` key).
"""

import pytest

from uploads.storage import StorageError, parse_capacity

GB = 10**9


def info(drives, **backend):
    return {"backend": {"backendType": "Erasure", **backend}, "servers": [{"drives": drives}]}


def drive(total, avail, state="ok"):
    return {"state": state, "totalspace": total, "availspace": avail, "usedspace": total - avail}


def test_single_drive_without_parity():
    capacity = parse_capacity(
        info([drive(250 * GB, 204 * GB)], standardSCParity=0, totalSets=[1], totalDrivesPerSet=[1])
    )
    assert (capacity.total_bytes, capacity.free_bytes) == (250 * GB, 204 * GB)


def test_erasure_parity_from_drives_per_set():
    # 4 drives, EC:2 -> half of the raw space is usable
    capacity = parse_capacity(
        info([drive(100 * GB, 80 * GB)] * 4, standardSCParity=2, totalSets=[1], totalDrivesPerSet=[4])
    )
    assert (capacity.total_bytes, capacity.free_bytes) == (200 * GB, 160 * GB)


def test_erasure_parity_from_data_drives_when_reported():
    capacity = parse_capacity(info([drive(100 * GB, 50 * GB)] * 4, standardSCData=[3], standardSCParity=1))
    assert (capacity.total_bytes, capacity.free_bytes) == (300 * GB, 150 * GB)


def test_offline_drives_are_ignored():
    capacity = parse_capacity(
        info([drive(100 * GB, 90 * GB), drive(100 * GB, 90 * GB, state="offline")], standardSCParity=0)
    )
    assert capacity.free_bytes == 90 * GB


def test_no_capacity_is_an_error():
    with pytest.raises(StorageError):
        parse_capacity({"servers": [{"drives": []}]})
