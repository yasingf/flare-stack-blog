import { getAllApprovedTabUrls } from "@/features/media/data/guitar-tab-metadata.data";
import * as ConfigService from "@/features/config/service/config.service";
import {
  getPublishedPostsForSitemapBatch,
  type SitemapPostRow,
} from "@/features/posts/data/posts.data";
import { buildFeed } from "@/features/posts/utils/feed";
import { getDb } from "@/lib/db";
import { clientEnv } from "@/lib/env/client.env";
import { serverEnv } from "@/lib/env/server.env";

export const SITE_DOCUMENT_CACHE_CONTROL = {
  feed: "public, max-age=3600, s-maxage=3600",
  manifest: "public, max-age=3600, s-maxage=3600",
  robots: "public, max-age=86400, s-maxage=86400",
  sitemap: "public, max-age=3600, s-maxage=3600",
} as const;

function buildManifest(
  site: Awaited<ReturnType<typeof ConfigService.getSiteConfig>>,
) {
  return {
    name: site.title,
    short_name: site.title,
    icons: [
      {
        src: site.icons.webApp192,
        sizes: "192x192",
      },
      {
        src: site.icons.webApp512,
        sizes: "512x512",
      },
    ],
    theme_color: "#ffffff",
    background_color: "#ffffff",
    display: "standalone",
  };
}

export async function buildFeedJson(env: Env, executionCtx: ExecutionContext) {
  const feed = await buildFeed(env, executionCtx);
  return feed.json1();
}

export async function buildRssXml(env: Env, executionCtx: ExecutionContext) {
  const feed = await buildFeed(env, executionCtx);
  return feed.rss2();
}

export async function buildAtomXml(env: Env, executionCtx: ExecutionContext) {
  const feed = await buildFeed(env, executionCtx);
  return feed.atom1();
}

const SITEMAP_BATCH_SIZE = 500;

async function getAllPublishedPostsForSitemap(env: Env) {
  const db = getDb(env);
  const posts: Array<SitemapPostRow> = [];

  let cursor: {
    publishedAt: Date;
    id: number;
  } | null = null;

  while (true) {
    const batch = await getPublishedPostsForSitemapBatch(db, {
      cursor: cursor ?? undefined,
      limit: SITEMAP_BATCH_SIZE,
    });

    if (batch.length === 0) {
      break;
    }

    posts.push(...batch);

    const lastPost = batch[batch.length - 1];
    if (!lastPost?.publishedAt) {
      break;
    }

    cursor = {
      publishedAt: lastPost.publishedAt,
      id: lastPost.id,
    };

    if (batch.length < SITEMAP_BATCH_SIZE) {
      break;
    }
  }

  return posts;
}

type PublicSiteUrl = {
  url: string;
  type: "page" | "post" | "guitar-tab";
  title: string;
  updatedAt: Date | null;
};

// Keep the admin submission list and the sitemap on the same public snapshot.
export async function getPublicSiteUrls(env: Env): Promise<PublicSiteUrl[]> {
  const base = `https://${serverEnv(env).DOMAIN}`;
  const guitarEnabled = clientEnv().VITE_ENABLE_GUITAR_TABS;
  const pages = [
    ["/", "首页"],
    ["/posts", "文章列表"],
    ["/friend-links", "友情链接"],
    ["/piano", "钢琴练习室"],
  ];
  if (guitarEnabled) pages.push(["/guitar-tabs", "吉他谱列表"]);
  const urls: PublicSiteUrl[] = pages.map(([path, title]) => ({
    url: base + path,
    title,
    type: "page",
    updatedAt: null,
  }));
  const [posts, tabs] = await Promise.all([
    getAllPublishedPostsForSitemap(env),
    guitarEnabled ? getAllApprovedTabUrls(getDb(env)) : [],
  ]);
  for (const post of posts) {
    if (!post.slug) continue;
    urls.push({
      url: base + "/post/" + encodeURIComponent(post.slug),
      type: "post",
      title: post.title,
      updatedAt: post.updatedAt ?? post.publishedAt ?? post.createdAt,
    });
  }
  for (const tab of tabs) {
    if (!tab.slug) continue;
    urls.push({
      url: base + "/guitar-tab/" + encodeURIComponent(tab.slug),
      type: "guitar-tab",
      title: [tab.title || "未命名", tab.artist].filter(Boolean).join(" — "),
      updatedAt: tab.updatedAt,
    });
  }
  return urls;
}

export async function buildSitemapXml(env: Env) {
  const urls = await getPublicSiteUrls(env);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(({ url, updatedAt }) => {
    const lastmod = updatedAt
      ? `<lastmod>${updatedAt.toISOString()}</lastmod>`
      : "";
    return `  <url><loc>${url}</loc>${lastmod}</url>`;
  })
  .join("\n")}
</urlset>`;
}

export function buildRobotsTxt(env: Env) {
  const { DOMAIN, ENVIRONMENT } = serverEnv(env);
  if (ENVIRONMENT === "dev") return "User-agent: *\nDisallow: /";
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /search
Disallow: /unsubscribe
Disallow: /login
Disallow: /register
Disallow: /forgot-password
Disallow: /verify-email
Disallow: /reset-link
Disallow: /profile
Disallow: /submit-friend-link
Sitemap: https://${DOMAIN}/sitemap.xml`;
}

export async function buildWebManifest(
  env: Env,
  executionCtx: ExecutionContext,
) {
  const site = await ConfigService.getSiteConfig({
    env,
    db: getDb(env),
    executionCtx,
  });

  return JSON.stringify(buildManifest(site), null, 2);
}
