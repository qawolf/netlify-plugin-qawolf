import { describe, expect, it } from "vitest";

import {
  buildCommitUrl,
  parseRepositoryUrl,
} from "../src/build/parseRepositoryUrl.js";

describe("parseRepositoryUrl", () => {
  it("parses HTTPS URLs with and without .git", () => {
    expect(parseRepositoryUrl("https://github.com/qawolf/app")).toEqual({
      host: "github.com",
      repository: "qawolf/app",
    });
    expect(parseRepositoryUrl("https://github.com/qawolf/app.git")).toEqual({
      host: "github.com",
      repository: "qawolf/app",
    });
    expect(
      parseRepositoryUrl("https://user:token@github.com/qawolf/app.git/"),
    ).toEqual({
      host: "github.com",
      repository: "qawolf/app",
    });
  });

  it("parses SCP-like and ssh:// URLs including nested GitLab subgroups", () => {
    expect(parseRepositoryUrl("git@github.com:qawolf/platform.git")).toEqual({
      host: "github.com",
      repository: "qawolf/platform",
    });
    expect(
      parseRepositoryUrl("git@gitlab.com:acme/web/storefront.git"),
    ).toEqual({
      host: "gitlab.com",
      repository: "acme/web/storefront",
    });
    expect(
      parseRepositoryUrl("ssh://git@github.com/qawolf/platform.git"),
    ).toEqual({
      host: "github.com",
      repository: "qawolf/platform",
    });
  });

  it("returns undefined for empty or unparseable URLs", () => {
    expect(parseRepositoryUrl(undefined)).toBeUndefined();
    expect(parseRepositoryUrl("")).toBeUndefined();
    expect(parseRepositoryUrl("not-a-url")).toBeUndefined();
    expect(parseRepositoryUrl("https://github.com/only-owner")).toBeUndefined();
  });
});

describe("buildCommitUrl", () => {
  it("builds GitHub and GitLab commit URLs", () => {
    expect(
      buildCommitUrl({
        host: "github.com",
        repository: "qawolf/app",
        sha: "abc1234",
      }),
    ).toBe("https://github.com/qawolf/app/commit/abc1234");

    expect(
      buildCommitUrl({
        host: "gitlab.com",
        repository: "acme/web/app",
        sha: "abc1234",
      }),
    ).toBe("https://gitlab.com/acme/web/app/-/commit/abc1234");
  });

  it("returns undefined for unknown hosts", () => {
    expect(
      buildCommitUrl({
        host: "git.internal.example",
        repository: "acme/app",
        sha: "abc1234",
      }),
    ).toBeUndefined();
  });
});
