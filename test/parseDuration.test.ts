import { describe, expect, it } from "vitest";

import { formatDuration, parseDuration } from "../src/build/parseDuration.js";

describe("parseDuration", () => {
  it("parses valid h/m/s durations", () => {
    expect(parseDuration("15m")).toBe(15 * 60 * 1000);
    expect(parseDuration("1h30m")).toBe(90 * 60 * 1000);
    expect(parseDuration("900s")).toBe(900 * 1000);
    expect(parseDuration(" 2H1M5S ")).toBe((2 * 3600 + 65) * 1000);
  });

  it("rejects bare numbers, zero, and malformed durations", () => {
    expect(parseDuration("")).toBe("invalid");
    expect(parseDuration("0s")).toBe("invalid");
    expect(parseDuration("15")).toBe("invalid");
    expect(parseDuration("30m1h")).toBe("invalid");
    expect(parseDuration("-5m")).toBe("invalid");
  });
});

describe("formatDuration", () => {
  it("formats milliseconds into readable units", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(15 * 60 * 1000)).toBe("15m");
    expect(formatDuration(90 * 60 * 1000 + 5000)).toBe("1h 30m 5s");
  });
});
