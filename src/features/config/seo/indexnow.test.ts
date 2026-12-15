import { afterEach, expect, it, vi } from "vitest";
import { indexNowVerification, submitIndexNow } from "./indexnow";
import { buildCanonicalUrl, publicPageHead } from "@/lib/seo";

const site = {
  DOMAIN: "example.org",
  ENVIRONMENT: "prod",
  INDEXNOW_KEY: "test-indexkey-1",
} as const;
const url = "https://example.org/test-indexkey-1.txt";

afterEach(() => vi.unstubAllGlobals());

it("serves just the configured IndexNow key on the exact production origin", async () => {
  const get = (link: string, method = "GET") =>
    indexNowVerification(new Request(link, { method }), site);
  expect(await get(url)?.text()).toBe(site.INDEXNOW_KEY);
  expect(await get(url, "HEAD")?.text()).toBe("");
  expect(get(url, "POST")).toBeUndefined();
  expect(
    get(url.replace("example.org", "preview.example.org")),
  ).toBeUndefined();
  expect(get(url + "1")).toBeUndefined();
  expect(
    indexNowVerification(new Request(url), { ...site, ENVIRONMENT: "dev" }),
  ).toBeUndefined();
});

it("skips disabled sites and refuses other hosts before making a request", async () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  await submitIndexNow({ ...site, INDEXNOW_KEY: undefined }, [url]);
  await submitIndexNow({ ...site, INDEXNOW_KEY: "short" }, [url]);
  await submitIndexNow({ ...site, ENVIRONMENT: "test" }, [url]);
  expect(
    await submitIndexNow(site, ["https://elsewhere.example/"]),
  ).toMatchObject({ success: false });
  expect(send).not.toHaveBeenCalled();
});

it("deduplicates URLs, reports pending verification and handles failed submissions", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", send);
  const page = "https://example.org/posts";
  expect(await submitIndexNow(site, [page, page])).toMatchObject({
    success: true,
    message: expect.stringContaining("等待验证"),
  });
  expect(send.mock.calls[0][1].redirect).toBe("manual");
  expect(send.mock.calls[0][0]).toBe("https://api.indexnow.org/indexnow");
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    host: site.DOMAIN,
    key: site.INDEXNOW_KEY,
    urlList: [page],
  });
  expect(await submitIndexNow(site, [page])).toMatchObject({ success: false });
  expect(await submitIndexNow(site, [page])).toMatchObject({ success: false });
});

it("uses a single absolute canonical for page and sharing metadata", () => {
  const canonicalHref = buildCanonicalUrl(site.DOMAIN, "/posts/", {
    tagName: "吉他",
    page: undefined,
  });
  const head = publicPageHead({
    title: "音乐",
    description: "互动吉他谱",
    canonicalHref,
    image: "/cover.jpg",
  });
  expect(head.links).toEqual([
    {
      rel: "canonical",
      href: "https://example.org/posts?tagName=" + encodeURIComponent("吉他"),
    },
  ]);
  expect(head.meta).toContainEqual({
    property: "og:url",
    content: canonicalHref,
  });
  expect(head.meta).toContainEqual({
    property: "og:image",
    content: "https://example.org/cover.jpg",
  });
});
