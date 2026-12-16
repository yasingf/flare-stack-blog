import { createHash } from "node:crypto";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { PostsTable } from "@/lib/db/schema";
import { handleAgentPost } from "./agent-post.server";

const token = "test".repeat(10);
const settings = {
  ...env,
  AGENT_POST_TOKEN_SHA256: createHash("sha256").update(token).digest("hex"),
  AGENT_POST_SSH_PUBLIC_KEY:
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAzTzrcdP2BLSkVlRZW6YJINmi4t50mqcaZEbtL5Xnn9 fixture",
};
const draft = { title: "随记", markdown: "## 出发\n\n今天读了 **两本** 书。" };
const endpoint = "https://example.com/api/agent/posts";
const list = () => getDb(env).select().from(PostsTable);
function send(
  data: unknown,
  overrides: Record<string, string> = {},
  config: Env = settings,
  url = endpoint,
) {
  return handleAgentPost(
    new Request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        ...overrides,
      },
      body: typeof data === "string" ? data : JSON.stringify(data),
    }),
    config,
  );
}

describe("Agent submissions", () => {
  it("fails closed without configuration and only serves the production origin", async () => {
    expect((await send(draft, {}, env)).status).toBe(404);
    expect(
      (
        await send(
          draft,
          {},
          settings,
          "https://alternate.example/api/agent/posts",
        )
      ).status,
    ).toBe(404);
    expect(
      (await handleAgentPost(new Request(endpoint), settings)).status,
    ).toBe(405);
  });
  it("rejects missing and invalid credentials without inserting anything", async () => {
    for (const Authorization of [
      "",
      "Bearer " + token + "x",
      "SSHSig invalid",
    ]) {
      expect((await send(draft, { Authorization })).status).toBe(401);
    }
    expect(await list()).toHaveLength(0);
  });
  it("checks JSON, size and write scope before creating a draft", async () => {
    expect((await send("bad-json")).status).toBe(400);
    expect((await send(draft, { "Content-Type": "text/plain" })).status).toBe(
      415,
    );
    expect(
      (await send({ ...draft, markdown: "字".repeat(90000) })).status,
    ).toBe(413);
    for (const extra of [
      { id: 1 },
      { status: "published" },
      { title: " " },
      { markdown: " " },
      { dryRun: "false" },
      { contentJson: {} },
    ]) {
      expect((await send({ ...draft, ...extra })).status).toBe(422);
    }
    expect(await list()).toHaveLength(0);
  });
  it("does not consume a request ID during a preview", async () => {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    expect((await send(draft, { "Idempotency-Key": "bad" })).status).toBe(400);
    expect((await send({ ...draft, dryRun: true }, headers)).status).toBe(200);
    expect(await list()).toHaveLength(0);
    expect((await send(draft, headers)).status).toBe(201);
  });

  it("supports a read-free preview with local image warnings", async () => {
    const response = await send({
      ...draft,
      markdown:
        "[链接](https://example.com/)\n" +
        draft.markdown +
        "\n\n![封面](./image.jpg)",
      dryRun: true,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      dryRun: true,
      localImageCount: 1,
    });
    expect(await list()).toHaveLength(0);
  });
  it("persists rich text without publishing and blocks simultaneous retries", async () => {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    const data = { ...draft, summary: "书单" };
    const results = await Promise.all([
      send(data, headers),
      send(data, headers),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const posts = await list();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      title: draft.title,
      summary: "书单",
      status: "draft",
      publicSnapshotJson: null,
      publishedAt: null,
      contentJson: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 } },
          { type: "paragraph" },
        ],
      },
    });
    expect(JSON.stringify(posts[0].contentJson)).toContain("bold");
    expect(await results.find((r) => r.ok)?.json()).toMatchObject({
      id: posts[0].id,
      status: "draft",
      editUrl: "https://example.com/admin/posts/edit/" + posts[0].id,
    });
  });

  it("accepts a real ssh-keygen signature once, bound to the body, timestamp and request ID", async () => {
    // ssh-keygen -Y sign -f test-key -n example.com/api/agent/posts -O hashalg=sha512 -
    const headers = {
      "X-Blog-Timestamp": "1800000000",
      "Idempotency-Key": "31e4424d-4fa0-48fe-a6aa-feab41ad36a4",
      Authorization:
        "SSHSig U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgDNPOtx0/YEtKRWVFlbpgkg2aLi3nSapxpkRu0vleef0AAAAbZXhhbXBsZS5jb20vYXBpL2FnZW50L3Bvc3RzAAAAAAAAAAZzaGE1MTIAAABTAAAAC3NzaC1lZDI1NTE5AAAAQNG5siVNF/IKtnHeMJvnkTAqAOfcibeJKM3yf1kzvZgtgXvY0JJ1ATgttej/tq4e1P/ThFbrqCqP10aIM6xudgI=",
    };
    const clock = vi.spyOn(Date, "now").mockReturnValue(1799999699000);
    expect((await send(draft, headers)).status).toBe(401);
    clock.mockReturnValue(1800000000000);
    expect((await send({ ...draft, title: "changed" }, headers)).status).toBe(
      401,
    );
    expect(
      (
        await send(draft, {
          ...headers,
          "Idempotency-Key": crypto.randomUUID(),
        })
      ).status,
    ).toBe(401);
    expect(
      (await send(draft, { ...headers, "X-Blog-Timestamp": "1800000001" }))
        .status,
    ).toBe(401);
    expect((await send({ ...draft, dryRun: true }, headers)).status).toBe(401);
    expect((await send(draft, headers)).status).toBe(201);
    expect((await send(draft, headers)).status).toBe(409);
    clock.mockReturnValue(1800000301000);
    expect((await send(draft, headers)).status).toBe(401);
    expect(await list()).toHaveLength(1);
  });
});
