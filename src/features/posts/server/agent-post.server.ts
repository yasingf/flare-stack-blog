import type { JSONContent } from "@tiptap/core";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import { parsePastedMarkdown } from "../editor/extensions/markdown-paste/parse-markdown";
import { createDraft } from "../services/posts.service";
import { verifyAgentSignature, verifyAgentToken } from "./agent-auth.server";

const MAX_BYTES = 256 * 1024;
const inputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().max(500).optional(),
  markdown: z
    .string()
    .min(1)
    .max(100_000)
    .refine((value) => value.trim().length > 0),
  dryRun: z.boolean().default(false),
});

function reply(status: number, data: object) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  });
  if (status === 401)
    headers.set(
      "WWW-Authenticate",
      'Bearer realm="drafts", SSHSig realm="drafts"',
    );
  if (status === 405) headers.set("Allow", "POST");
  return Response.json(data, { status, headers });
}

async function readBody(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const body = new Uint8Array(MAX_BYTES);
  let length = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) return body.subarray(0, length);
    if (length + chunk.value.length > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    body.set(chunk.value, length);
    length += chunk.value.length;
  }
}

function validLinks(node: JSONContent): boolean {
  for (const mark of node.marks ?? []) {
    if (mark.type !== "link") continue;
    const url = URL.parse(mark.attrs?.href ?? "", "https://example.org/");
    if (!url || !["https:", "http:", "mailto:"].includes(url.protocol))
      return false;
  }
  return node.content?.every(validLinks) ?? true;
}

export async function handleAgentPost(
  request: Request,
  env: Env,
): Promise<Response> {
  const config = serverEnv(env);
  const url = new URL(request.url);
  if (
    url.origin !== "https://" + config.DOMAIN ||
    !(config.AGENT_POST_TOKEN_SHA256 || config.AGENT_POST_SSH_PUBLIC_KEY)
  ) {
    return reply(404, { code: "NOT_FOUND" });
  }
  if (request.method !== "POST")
    return reply(405, { code: "METHOD_NOT_ALLOWED" });
  const unauthorized = () => reply(401, { code: "UNAUTHORIZED" });
  const headers = request.headers;
  const auth = headers.get("authorization") ?? "";
  const token = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(auth)?.[1];
  const signature = /^SSHSig ([a-zA-Z0-9+/]{1,768}={0,2})$/i.exec(auth)?.[1];
  if (
    !signature &&
    (!token || !verifyAgentToken(token, config.AGENT_POST_TOKEN_SHA256))
  )
    return unauthorized();
  const limited = await enforceIpRateLimit(request, {
    capacity: 30,
    interval: "1m",
    key: "agent-post",
  });
  if (limited) return limited;
  if (
    headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return reply(415, { code: "JSON_REQUIRED" });
  }
  const requestId = headers.get("idempotency-key");
  if (requestId !== null && !z.uuid().safeParse(requestId).success) {
    return reply(400, { code: "INVALID_IDEMPOTENCY_KEY" });
  }
  const body = await readBody(request);
  if (!body) return reply(413, { code: "REQUEST_TOO_LARGE" });
  if (
    signature &&
    (!requestId ||
      !(await verifyAgentSignature(
        config,
        signature,
        headers.get("x-blog-timestamp") ?? "",
        requestId,
        body,
      )))
  )
    return unauthorized();

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return reply(400, { code: "INVALID_JSON" });
  }
  const input = inputSchema.safeParse(json);
  if (!input.success)
    return reply(422, {
      code: "INVALID_DRAFT",
      fields: input.error.issues.map((issue) => issue.path[0] ?? "body"),
    });
  const { title, markdown, summary, dryRun } = input.data;
  let parsed;
  try {
    parsed = parsePastedMarkdown(markdown);
    if (!parsed.content.length || !parsed.content.every(validLinks))
      return reply(422, { code: "INVALID_MARKDOWN" });
  } catch {
    return reply(422, { code: "INVALID_MARKDOWN" });
  }
  const { content, localImageCount } = parsed;
  if (dryRun)
    return reply(200, { dryRun, blocks: content.length, localImageCount });

  // This bucket cannot refill within the entire +/-5 minute signature window.
  // Sharing the reservation across IPs also protects retries from another host.
  if (requestId) {
    const guard = await getRateLimiter(
      "agent-draft:" + requestId.toLowerCase(),
    );
    if (!(await guard.checkLimit({ capacity: 1, interval: "15m" })).allowed) {
      return reply(409, { code: "DUPLICATE_REQUEST" });
    }
  }

  try {
    const { id } = await createDraft(
      { db: getDb(env), env },
      {
        title,
        summary,
        contentJson: { type: "doc", content },
      },
    );
    return reply(201, {
      id,
      status: "draft",
      editUrl: url.origin + "/admin/posts/edit/" + id,
      localImageCount,
    });
  } catch {
    return reply(500, { code: "DRAFT_CREATION_FAILED" });
  }
}
