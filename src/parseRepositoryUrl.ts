export type ParsedRepository = {
  host: string;
  repository: string;
};

// Matches SCP-like git URLs such as `git@github.com:owner/repo.git`.
const scpUrlPattern = /^[^@/\s]+@([^@/:\s]+):(.+)$/u;

function normalizeRepoPath(rawPath: string): string | undefined {
  const cleaned = rawPath
    .trim()
    .replace(/^\/+/u, "")
    .replace(/\/+$/u, "")
    .replace(/\.git$/iu, "");
  const segments = cleaned.split("/").filter(Boolean);
  if (segments.length < 2) return undefined;
  return segments.join("/");
}

/**
 * Extracts host and repository path (for example `owner/repo` or
 * `group/subgroup/repo`) from an HTTPS, SSH, or SCP-like git URL.
 */
export function parseRepositoryUrl(
  rawUrl: string | undefined,
): ParsedRepository | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return undefined;

  const scpMatch = scpUrlPattern.exec(trimmed);
  if (scpMatch) {
    const host = scpMatch[1]?.toLowerCase();
    const repository = scpMatch[2] ? normalizeRepoPath(scpMatch[2]) : undefined;
    if (!host || !repository) return undefined;
    return { host, repository };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  const host = parsed.hostname.toLowerCase();
  const repository = normalizeRepoPath(parsed.pathname);
  if (!host || !repository) return undefined;
  return { host, repository };
}

/** Builds a commit URL for hosts with a standard commit path layout. */
export function buildCommitUrl({
  host,
  repository,
  sha,
}: {
  host: string;
  repository: string;
  sha: string;
}): string | undefined {
  if (host === "github.com") {
    return `https://github.com/${repository}/commit/${sha}`;
  }
  if (host === "gitlab.com") {
    return `https://gitlab.com/${repository}/-/commit/${sha}`;
  }
  return undefined;
}
