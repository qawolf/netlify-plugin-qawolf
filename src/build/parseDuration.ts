const unitMs = {
  h: 60 * 60 * 1000,
  m: 60 * 1000,
  s: 1000,
};

/**
 * Parses a duration made of hours, minutes, and seconds in that order, such as
 * `15m`, `1h30m`, or `900s`. A bare number has no unit and is rejected.
 */
export function parseDuration(text: string): number | "invalid" {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/u.exec(
    text.trim().toLowerCase(),
  );
  if (!match) return "invalid";
  const [, hours, minutes, seconds] = match;
  if (hours === undefined && minutes === undefined && seconds === undefined) {
    return "invalid";
  }
  const ms =
    Number(hours ?? 0) * unitMs.h +
    Number(minutes ?? 0) * unitMs.m +
    Number(seconds ?? 0) * unitMs.s;
  return ms > 0 ? ms : "invalid";
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [
    hours > 0 ? `${hours}h` : "",
    minutes > 0 ? `${minutes}m` : "",
    seconds > 0 || totalSeconds === 0 ? `${seconds}s` : "",
  ];
  return parts.filter(Boolean).join(" ");
}
