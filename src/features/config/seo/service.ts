import { getSystemConfig } from "../service/config.service";
import { serverEnv } from "@/lib/env/server.env";
import { ORPCError } from "@orpc/server";
import { getPublicSiteUrls } from "@/features/site-documents/service/site-documents.service";
import { submitIndexNow } from "./indexnow";

export function getSiteUrls(context: DbContext) {
  return getPublicSiteUrls(context.env);
}

export async function submitUrlsToSearchEngines(
  context: DbContext & { executionCtx: ExecutionContext },
  urls: Array<string>,
): Promise<{
  indexNow?: { success: boolean; message: string };
  bing?: { success: boolean; message: string };
  baidu?: { success: boolean; message: string };
  submittedUrls: Array<string>;
}> {
  const allowed = new Set((await getSiteUrls(context)).map((page) => page.url));
  if (urls.some((url) => !allowed.has(url)))
    throw new ORPCError("BAD_REQUEST", {
      message: "请刷新列表并仅选择当前公开的网址",
    });
  const config = await getSystemConfig(context);
  const { DOMAIN } = serverEnv(context.env);
  const siteUrl = `https://${DOMAIN}`;
  const results: {
    indexNow?: { success: boolean; message: string };
    bing?: { success: boolean; message: string };
    baidu?: { success: boolean; message: string };
    submittedUrls: Array<string>;
  } = { submittedUrls: urls };

  const indexNow = await submitIndexNow(serverEnv(context.env), urls);
  if (indexNow) results.indexNow = indexNow;
  // IndexNow includes Bing. Retain the direct API for sites without it.
  if (!indexNow?.success && config?.seo?.bingApiKey) {
    try {
      const resp = await fetch(
        `https://ssl.bing.com/webmaster/api.svc/json/SubmitUrlbatch?apikey=${config.seo.bingApiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            siteUrl,
            urlList: urls,
          }),
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (resp.ok) {
        results.bing = {
          success: true,
          message: `已提交 ${urls.length} 个 URL`,
        };
      } else {
        results.bing = {
          success: false,
          message: `HTTP ${resp.status}`,
        };
      }
    } catch (err) {
      results.bing = {
        success: false,
        message: err instanceof Error ? err.message : "请求失败",
      };
    }
  }

  // ── 百度 URL 推送 ──
  if (config?.seo?.baiduPushToken) {
    try {
      const resp = await fetch(
        `https://data.zz.baidu.com/urls?site=${siteUrl}&token=${config.seo.baiduPushToken}`,
        {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: urls.join("\n"),
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        },
      );
      const data: {
        success?: number;
        remain?: number;
        error?: number;
        message?: string;
      } = await resp.json();
      if (data.success !== undefined) {
        results.baidu = {
          success: data.success === urls.length,
          message: `成功推送 ${data.success} 条，今日剩余配额 ${data.remain ?? "未知"}`,
        };
      } else {
        results.baidu = {
          success: false,
          message: data.message || `错误码 ${data.error ?? "未知"}`,
        };
      }
    } catch (err) {
      results.baidu = {
        success: false,
        message: err instanceof Error ? err.message : "请求失败",
      };
    }
  }

  return results;
}
