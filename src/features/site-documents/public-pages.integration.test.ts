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
import {
  buildSitemapXml,
  buildRssXml,
  buildFeedJson,
  buildAtomXml,
} from "./service/site-documents.service";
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

it("sends the full public snapshot to all feed formats without leaking edits", async () => {
  const { db, env, executionCtx } = createAdminTestContext();
  const publishedAt = "2025-01-01T00:00:00.000Z";
  await db.insert(PostsTable).values({
    title: "unreleased",
    slug: "secret",
    publicSlug: "public",
    contentJson: {
      type: "doc",
      content: [{ type: "text", text: "pending edits" }],
    },
    publicSnapshotJson: {
      title: "Song",
      slug: "public",
      summary: "Summary",
      publishedAt,
      pinnedAt: null,
      cover: null,
      tagIds: [],
      categoryId: null,
      contentJson: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Read more",
                marks: [{ type: "link", attrs: { href: "/piano" } }],
              },
            ],
          },
          {
            type: "guitarPro",
            attrs: { fileName: "song.gp", src: "/images/song.gp" },
          },
        ],
      },
    },
  });
  const json = JSON.parse(await buildFeedJson(env, executionCtx));
  expect(json.feed_url).toMatch(/\/feed\.json$/);
  expect(json.items).toHaveLength(1);
  const [item] = json.items;
  expect(item.date_published).toBe(publishedAt);
  expect(item.url).toMatch(/\/post\/public$/);
  expect(item.content_html).toContain(
    `<a href="${new URL("/piano", item.url).href}">Read more</a>`,
  );
  expect(item.content_html).toContain(`<a href="${item.url}">`);
  expect(item.content_html).toContain("song.gp");
  for (const xml of [
    await buildRssXml(env, executionCtx),
    await buildAtomXml(env, executionCtx),
  ]) {
    expect(xml).toContain(item.content_html);
    expect(xml).not.toMatch(/secret|pending edits|unreleased/);
  }
  expect(JSON.stringify(json)).not.toMatch(/secret|pending edits|unreleased/);
});
