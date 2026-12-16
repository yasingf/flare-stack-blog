import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createVersionChecker,
  fetchLatestCommitFromGitHub,
} from "./service/version.service";
import { VERSION_CACHE_KEYS } from "./version.schema";

type VersionContext = BaseContext & { executionCtx: ExecutionContext };

function createVersionContext() {
  const values = new Map<string, string>();
  const backgroundTasks: Array<Promise<unknown>> = [];

  const context = {
    env: {
      KV: {
        get: vi.fn(async (key: string, type?: string) => {
          const value = values.get(key) ?? null;
          if (value === null || type !== "json") return value;
          return JSON.parse(value);
        }),
        put: vi.fn(async (key: string, value: string) => {
          values.set(key, value);
        }),
      },
    },
    executionCtx: {
      waitUntil(task: Promise<unknown>) {
        backgroundTasks.push(task);
      },
    },
  } as unknown as VersionContext;

  return {
    context,
    values,
    async flushBackgroundTasks() {
      await Promise.all(backgroundTasks);
    },
  };
}

const running = "a".repeat(40);
const newer = "b".repeat(40);
const repo = "yasingf/flare-stack-blog";

function checkerFor(sha: string, fetchLatestCommit = vi.fn(async () => newer)) {
  return createVersionChecker({
    getCurrentVersion: () => sha,
    fetchLatestCommit,
  });
}

describe("blog version checker", () => {
  it("points to the fork diff, and the deployed commit when in sync", async () => {
    const { context } = createVersionContext();
    expect((await checkerFor(running).refresh(context)).data).toEqual({
      latestVersion: newer,
      currentVersion: running,
      hasUpdate: true,
      releaseUrl: `https://github.com/${repo}/compare/${running}...${newer}`,
    });
    expect((await checkerFor(newer).refresh(context)).data).toEqual({
      latestVersion: newer,
      currentVersion: newer,
      hasUpdate: false,
      releaseUrl: `https://github.com/${repo}/commit/${newer}`,
    });
  });

  it.each(["", "v3.6.1", "3.6.1", "abc123", "x".repeat(40)])(
    "rejects invalid build or remote IDs (%s)",
    async (value) => {
      const { context } = createVersionContext();
      const read = vi.fn(async () => value);
      expect((await checkerFor(value, read).check(context)).error).toEqual({
        reason: "FETCH_FAILED",
      });
      expect(read).not.toHaveBeenCalled();
      expect((await checkerFor(running, read).refresh(context)).error).toEqual({
        reason: "FETCH_FAILED",
      });
    },
  );

  it("does not reuse the old upstream release or another deployment's result", async () => {
    const { context, values, flushBackgroundTasks } = createVersionContext();
    values.set(
      "version:latest-release",
      JSON.stringify({
        version: "v99.0.0",
        releaseUrl: "https://example.org/releases/tag/v99.0.0",
      }),
    );
    values.set("version:recent-failure", "1");
    const read = vi.fn(async () => newer);
    const old = checkerFor(running, read);
    expect(await old.cached(context)).toBeNull();
    expect((await old.check(context)).data?.hasUpdate).toBe(true);
    await flushBackgroundTasks();
    expect((await old.check(context)).data?.hasUpdate).toBe(true);
    expect(read).toHaveBeenCalledOnce();
    const current = checkerFor(newer, read);
    expect(await current.cached(context)).toBeNull();
    expect((await current.check(context)).data?.hasUpdate).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("lets a forced check bypass the cache and replace its value", async () => {
    const { context, values, flushBackgroundTasks } = createVersionContext();
    const read = vi.fn(async () => newer);
    const checker = checkerFor(running, read);
    const key = VERSION_CACHE_KEYS.latestCommit(running).join(":");
    values.set(key, JSON.stringify(running));
    expect((await checker.cached(context))?.hasUpdate).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect((await checker.refresh(context)).data?.hasUpdate).toBe(true);
    await flushBackgroundTasks();
    expect((await checker.cached(context))?.latestVersion).toBe(newer);
    values.set(key, "invalid json");
    expect(await checker.cached(context)).toBeNull();
    expect(read).toHaveBeenCalledOnce();
  });

  it("remembers failures without blocking a manual retry", async () => {
    const { context, flushBackgroundTasks } = createVersionContext();
    const read = vi
      .fn(async () => newer)
      .mockRejectedValueOnce(new Error("network"));
    const checker = checkerFor(running, read);
    expect((await checker.check(context)).error).toMatchObject({
      reason: "FETCH_FAILED",
    });
    await flushBackgroundTasks();
    expect((await checker.check(context)).error).toMatchObject({
      reason: "FETCH_FAILED",
    });
    expect(read).toHaveBeenCalledOnce();
    expect((await checker.refresh(context)).data?.latestVersion).toBe(newer);
    await flushBackgroundTasks();
    expect((await checker.check(context)).data?.latestVersion).toBe(newer);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("GitHub main branch comparison", () => {
  afterEach(() => vi.unstubAllGlobals());

  function compare(status: string, base: string, ancestor = running) {
    return Response.json({
      status,
      base_commit: { sha: base },
      merge_base_commit: { sha: ancestor },
    });
  }
  function feed(...commits: string[]) {
    return new Response(
      `<feed>${commits.map((sha) => `<entry>\n  <id>tag:github.com,2008:Grit::Commit/${sha}</id></entry>`).join("")}</feed>`,
    );
  }

  it.each([
    ["identical", running],
    ["behind", newer],
  ])(
    "compares the running build against our main branch (%s)",
    async (status, sha) => {
      const fetch = vi.fn(async () => compare(status, sha));
      vi.stubGlobal("fetch", fetch);
      expect(await fetchLatestCommitFromGitHub(running)).toBe(sha);
      expect(fetch).toHaveBeenCalledWith(
        `https://api.github.com/repos/${repo}/compare/main...${running}?per_page=1`,
        expect.objectContaining({ redirect: "error" }),
      );
    },
  );
  it.each([
    ["diverged", newer],
    ["ahead", newer],
    ["behind", running],
    ["identical", newer],
  ])(
    "does not mistake an unexpected %s result for a confirmed update",
    async (status, sha) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => compare(status, sha)),
      );
      await expect(fetchLatestCommitFromGitHub(running)).rejects.toThrow();
    },
  );

  it("rejects an unrelated merge base", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => compare("behind", newer, "c".repeat(40))),
    );
    await expect(fetchLatestCommitFromGitHub(running)).rejects.toThrow();
  });
  it("falls back to recent main history without forwarding the API token", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(feed(newer, running));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchLatestCommitFromGitHub(running, "token")).toBe(newer);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer token");
    expect(fetch.mock.calls[1][0]).toBe(
      `https://github.com/${repo}/commits/main.atom`,
    );
    expect(fetch.mock.calls[1][1].headers).not.toHaveProperty("Authorization");
  });
  it("rejects an inconclusive feed instead of announcing a false update", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValueOnce(new Error("timeout"))
        .mockResolvedValueOnce(feed(newer)),
    );
    await expect(fetchLatestCommitFromGitHub(running)).rejects.toThrow();
  });
});
