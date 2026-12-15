import { serverEnv, type ServerEnv } from "@/lib/env/server.env";

type IndexNowConfig = Pick<
  ServerEnv,
  "DOMAIN" | "ENVIRONMENT" | "INDEXNOW_KEY"
>;

function getKey(config: IndexNowConfig) {
  const key = config.INDEXNOW_KEY;
  return config.ENVIRONMENT === "prod" &&
    key &&
    /^[a-zA-Z0-9-]{8,128}$/.test(key)
    ? key
    : undefined;
}

export function indexNowVerification(request: Request, config: IndexNowConfig) {
  const key = getKey(config);
  if (!key || !["GET", "HEAD"].includes(request.method)) return;
  const url = new URL(request.url);
  if (
    url.origin !== "https://" + config.DOMAIN ||
    url.pathname !== "/" + key + ".txt"
  )
    return;
  return new Response(request.method === "HEAD" ? null : key, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

export async function submitIndexNow(config: IndexNowConfig, urls: string[]) {
  const key = getKey(config);
  const host = config.DOMAIN;
  if (!key || urls.length === 0) return;
  try {
    const urlList = [...new Set(urls)];
    if (urlList.some((url) => new URL(url).origin !== "https://" + host))
      return { success: false, message: "网址与站点域名不符" };
    const response = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, urlList }),
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 200 || response.status === 202) {
      return {
        success: true,
        message: `已接收 ${urlList.length} 个网址${response.status === 202 ? "，等待验证站点密钥" : ""}`,
      };
    }
    return { success: false, message: "IndexNow HTTP " + response.status };
  } catch {
    return { success: false, message: "IndexNow 请求失败" };
  }
}

// Only call after a change to a public snapshot or an approved score.
// Failed notifications must never fail a publication or disclose the key.
export function notifyIndexNow(
  context: { env: Env; executionCtx: ExecutionContext },
  paths: string[],
) {
  const config = serverEnv(context.env);
  if (!getKey(config)) return;
  context.executionCtx.waitUntil(
    submitIndexNow(
      config,
      paths.map((path) => "https://" + config.DOMAIN + path),
    ).then((result) => {
      if (result && !result.success) console.warn(result.message);
    }),
  );
}
