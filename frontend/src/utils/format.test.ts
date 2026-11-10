import { describe, expect, it } from "vitest";

import { formatBytes, formatDuration, formatNumber } from "./format";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1536, "1.50 KB"],
    [10 * 1024 * 1024, "10.0 MB"],
    [1024 ** 4, "1.00 TB"],
    [null, "\u2014"],
  ])("%s -> %s", (input, expected) => {
    expect(formatBytes(input as number | null)).toBe(expected);
  });
});

describe("formatDuration", () => {
  it.each([
    [30, "< 1m"],
    [125, "2m"],
    [3725, "1h 2m"],
    [90000, "1d 1h"],
    [null, "\u2014"],
  ])("%s -> %s", (input, expected) => {
    expect(formatDuration(input as number | null)).toBe(expected);
  });
});

it("formatNumber uses thousands separators", () => {
  expect(formatNumber(1234567)).toBe("1,234,567");
  expect(formatNumber(null)).toBe("\u2014");
});
