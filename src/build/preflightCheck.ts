export type PreflightResult =
  | { kind: "ok"; status: number }
  | { kind: "auth-blocked"; status: number }
  | { kind: "unreachable"; detail: string };

/**
 * Performs a fast HEAD (falling back to GET) check against the live deploy URL
 * so password-protected or Basic-Auth previews surface a clear warning before
 * QA Wolf runs hit a 401/403 wall. Never throws or fails the deploy on its own.
 */
export async function checkDeployUrlReachability(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5_000,
): Promise<PreflightResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = await fetchImpl(url, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status === 405) {
      response = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
    }
    if (response.status === 401 || response.status === 403) {
      return { kind: "auth-blocked", status: response.status };
    }
    return { kind: "ok", status: response.status };
  } catch (error) {
    return {
      detail: error instanceof Error ? error.message : String(error),
      kind: "unreachable",
    };
  } finally {
    clearTimeout(timer);
  }
}
