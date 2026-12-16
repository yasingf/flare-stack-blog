import { z } from "zod";
import * as kvStore from "@/features/cache/kv-store";
import {
  BLOG_REPOSITORY,
  CommitShaSchema,
  DEPLOY_BRANCH,
  UpdateCheckResultSchema,
  VERSION_CACHE_KEYS,
  type UpdateCheckResult,
} from "@/features/version/version.schema";
import { ms } from "@/lib/duration";
import { serverEnv } from "@/lib/env/server.env";
import type { Result } from "@/lib/errors";
import { err, ok } from "@/lib/errors";

const REPO_URL = `https://github.com/${BLOG_REPOSITORY}`;
const COMMIT_TTL = "6h";
const FAILURE_TTL = "30m";
const GITHUB_REQUEST_TIMEOUT = ms("5s");

type VersionContext = BaseContext & { executionCtx: ExecutionContext };
type CheckResult = Result<UpdateCheckResult, { reason: "FETCH_FAILED" }>;

function updateResult(
  currentVersion: string,
  latestVersion: string,
): UpdateCheckResult {
  const hasUpdate = currentVersion !== latestVersion;
  return UpdateCheckResultSchema.parse({
    currentVersion,
    latestVersion,
    hasUpdate,
    releaseUrl: hasUpdate
      ? `${REPO_URL}/compare/${currentVersion}...${latestVersion}`
      : `${REPO_URL}/commit/${latestVersion}`,
  });
}

export function createVersionChecker({
  getCurrentVersion,
  fetchLatestCommit,
}: {
  getCurrentVersion: () => string;
  fetchLatestCommit: (
    context: VersionContext,
    deployed: string,
  ) => Promise<string>;
}) {
  async function resolve(
    context: VersionContext,
    refresh: boolean,
  ): Promise<CheckResult> {
    try {
      const current = CommitShaSchema.parse(getCurrentVersion());
      const key = VERSION_CACHE_KEYS.latestCommit(current);
      const failureKey = VERSION_CACHE_KEYS.recentFailure(current);
      const fetcher = async () => {
        if (!refresh && (await kvStore.get(context, failureKey))) {
          throw new Error("Previous version check failed. Refresh to retry.");
        }
        try {
          return CommitShaSchema.parse(
            await fetchLatestCommit(context, current),
          );
        } catch (error) {
          context.executionCtx.waitUntil(
            kvStore.put(context, failureKey, "1", { ttl: FAILURE_TTL }),
          );
          throw error;
        }
      };
      if (!refresh) {
        const latest = await kvStore.remember(
          context,
          key,
          CommitShaSchema,
          fetcher,
          { ttl: COMMIT_TTL },
        );
        return ok(updateResult(current, latest));
      }

      const latest = await fetcher();
      context.executionCtx.waitUntil(
        kvStore.put(context, key, JSON.stringify(latest), { ttl: COMMIT_TTL }),
      );
      return ok(updateResult(current, latest));
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "version check failed",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return err({ reason: "FETCH_FAILED" });
    }
  }

  // The overview must never make a network request or show an old build's alert.
  async function cached(
    context: BaseContext,
  ): Promise<UpdateCheckResult | null> {
    const current = CommitShaSchema.safeParse(getCurrentVersion());
    if (!current.success) return null;
    const stored = await kvStore.get(
      context,
      VERSION_CACHE_KEYS.latestCommit(current.data),
    );
    if (!stored) return null;
    try {
      return updateResult(
        current.data,
        CommitShaSchema.parse(JSON.parse(stored)),
      );
    } catch {
      return null;
    }
  }
  return {
    check: (context: VersionContext) => resolve(context, false),
    refresh: (context: VersionContext) => resolve(context, true),
    cached,
  };
}

const ComparisonSchema = z.object({
  status: z.enum(["identical", "behind"]),
  base_commit: z.object({ sha: CommitShaSchema }),
  merge_base_commit: z.object({ sha: CommitShaSchema }),
});

export async function fetchLatestCommitFromGitHub(
  deployed: string,
  token?: string,
) {
  CommitShaSchema.parse(deployed);
  // main is the base: its SHA and the deployed commit's ancestry arrive
  // together, even when the two commits have identical package versions.
  const url = `https://api.github.com/repos/${BLOG_REPOSITORY}/compare/${DEPLOY_BRANCH}...${deployed}?per_page=1`;
  const response = await fetch(url, {
    headers: {
      "User-Agent": "flare-stack-blog",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT),
  }).catch(() => null);
  if (!response?.ok) {
    // Unauthenticated API calls on Workers share a rate limit. The public feed
    // contains recent commits on this branch only. Never send credentials to it.
    return await fetchFromBranchFeed(deployed);
  }

  const comparison = ComparisonSchema.parse(await response.json());
  const latest = comparison.base_commit.sha;
  if (
    comparison.merge_base_commit.sha !== deployed ||
    (comparison.status === "identical") !== (latest === deployed)
  ) {
    throw new Error("GitHub could not confirm this deployment on the branch.");
  }
  return latest;
}

async function fetchFromBranchFeed(deployed: string) {
  const response = await fetch(`${REPO_URL}/commits/${DEPLOY_BRANCH}.atom`, {
    headers: {
      "User-Agent": "flare-stack-blog",
      Accept: "application/atom+xml",
    },
    redirect: "error",
    signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT),
  });
  if (!response.ok)
    throw new Error(`GitHub commit feed error: ${response.status}`);
  const xml = await response.text();
  const commits = Array.from(
    xml.matchAll(
      /<entry>\s*<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/g,
    ),
    (entry) => entry[1],
  );
  if (!commits.includes(deployed))
    throw new Error("Deployment missing from recent branch history.");
  return commits[0];
}

export const versionChecker = createVersionChecker({
  getCurrentVersion: () => __APP_COMMIT__,
  fetchLatestCommit: (context, deployed) =>
    fetchLatestCommitFromGitHub(deployed, serverEnv(context.env).GITHUB_TOKEN),
});
