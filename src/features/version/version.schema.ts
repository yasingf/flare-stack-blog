import { z } from "zod";

export const BLOG_REPOSITORY = "yasingf/flare-stack-blog";
export const DEPLOY_BRANCH = "main";
export const CommitShaSchema = z.string().regex(/^[0-9a-f]{40}$/);

export function shortCommit(sha: string) {
  return sha.slice(0, 8);
}

// Preserve the admin API field names. Version values identify the exact builds
// even when several deployments have the same package.json version.
export const UpdateCheckResultSchema = z.object({
  latestVersion: CommitShaSchema,
  currentVersion: CommitShaSchema,
  hasUpdate: z.boolean(),
  releaseUrl: z.url(),
});
export type UpdateCheckResult = z.infer<typeof UpdateCheckResultSchema>;

const source = ["version", BLOG_REPOSITORY, DEPLOY_BRANCH] as const;
export const VERSION_CACHE_KEYS = {
  latestCommit: (deployed: string) => [...source, deployed, "latest"] as const,
  recentFailure: (deployed: string) =>
    [...source, deployed, "recent-failure"] as const,
};
