import { count, isNotNull, sql } from "drizzle-orm";
import { publicProcedure } from "@/lib/orpc/procedure";
import { PostsTable } from "@/lib/db/schema";
import { getApprovedCount } from "@/features/media/data/guitar-tab-metadata.data";
import * as Tags from "@/features/tags/tags.service";

export const publicStats = publicProcedure
  .route({ method: "GET", path: "/site/stats" })
  .handler(async ({ context }) => {
    const [posts, tags, totalGuitarTabs] = await Promise.all([
      context.db
        .select({
          total: count(),
          latestPublishedAt: sql<
            string | null
          >`max(json_extract(${PostsTable.publicSnapshotJson}, '$.publishedAt'))`,
        })
        .from(PostsTable)
        .where(isNotNull(PostsTable.publicSnapshotJson)),
      Tags.getPublicTags(context),
      getApprovedCount(context.db),
    ]);
    return {
      totalPosts: posts[0].total,
      latestPublishedAt: posts[0].latestPublishedAt,
      totalTags: tags.length,
      totalGuitarTabs,
    };
  });
