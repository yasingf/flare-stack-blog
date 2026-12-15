import { createAdminTestContext } from "tests/test-utils";
import { expect, it } from "vitest";
import {
  MediaTable,
  GuitarTabMetadataTable,
  PostsTable,
} from "@/lib/db/schema";
import { incrementViewCount } from "@/features/media/data/guitar-tab-metadata.data";
import {
  getSiteUrls,
  submitUrlsToSearchEngines,
} from "@/features/config/seo/service";
import { buildSitemapXml } from "./service/site-documents.service";
import * as Search from "@/features/search/service/search.service";
import { replaceSearchDocuments } from "@/features/search/data/search.data";

it("keeps public listings and sitemap in sync, and ignores views and drafts", async () => {
  const context = createAdminTestContext();
  const { db, env } = context;
  const [media] = await db
    .insert(MediaTable)
    .values({
      key: "test.gp5",
      url: "/images/test.gp5",
      fileName: "test.gp5",
      mimeType: "application/x-guitar-pro",
      sizeInBytes: 100,
    })
    .returning();
  const [tab] = await db
    .insert(GuitarTabMetadataTable)
    .values({
      mediaId: media.id,
      title: "test",
      slug: "test",
      status: "approved",
      updatedAt: new Date(1000000),
    })
    .returning();
  await db
    .insert(PostsTable)
    .values({ title: "private", slug: "private", status: "draft" });
  const before = await buildSitemapXml(env);
  const pages = await getSiteUrls(context);
  const paths = pages.map((p) => new URL(p.url).pathname);
  expect(paths).toContain("/piano");
  expect(paths).toContain("/friend-links");
  expect(paths).toContain("/guitar-tab/test");
  expect(paths).not.toContain("/post/private");
  expect(
    [...before.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]),
  ).toEqual(pages.map((p) => p.url));
  await incrementViewCount(db, tab.id);
  expect(await buildSitemapXml(env)).toEqual(before);
  expect((await db.select().from(GuitarTabMetadataTable))[0].viewCount).toBe(1);
  await expect(
    submitUrlsToSearchEngines(context, [
      new URL("/post/private", pages[0].url).href,
    ]),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

it("indexes only the published version and keeps the index intact on batch failure", async () => {
  const context = createAdminTestContext();
  const { db } = context;
  const contentJson = { type: "doc", content: [] };
  await db.insert(PostsTable).values({
    id: 1,
    title: "unreleased",
    slug: "secret",
    contentJson,
    publicSlug: "public",
    publicSnapshotJson: {
      title: "Cloudflare 与珊瑚海",
      summary: "",
      slug: "public",
      contentJson,
      tagIds: [],
      categoryId: null,
      publishedAt: new Date().toISOString(),
      pinnedAt: null,
      cover: null,
    },
  });
  const pages = await getSiteUrls(context);
  expect(pages.find((p) => p.type === "post")).toMatchObject({
    title: "Cloudflare 与珊瑚海",
    url: expect.stringMatching(/\/post\/public$/),
  });
  const find = (q: string) => Search.search(context, { q, limit: 10, v: "1" });
  expect(await find("Cloudflare")).toHaveLength(0);
  expect(await Search.rebuildIndex(context)).toMatchObject({ indexed: 1 });
  expect(await find("珊瑚海")).toHaveLength(1);
  expect(await find("unreleased")).toHaveLength(0);
  const version = await Search.getIndexVersion(context);
  const row = {
    postId: 3,
    slug: "other",
    title: "test",
    summary: "",
    content: "",
    tags: [],
    tokens: "test",
  };
  await expect(replaceSearchDocuments(db, [row, row])).rejects.toThrow();
  expect(await Search.getIndexVersion(context)).toEqual(version);
  expect(await find("Cloudflare")).toHaveLength(1);
});
