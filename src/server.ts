import { WorkerEntrypoint } from "cloudflare:workers";
import handler from "@tanstack/react-start/server-entry";
import { applyWorkersCachePurge } from "@/features/cache/workers-cache";
import {
  applyWorkersCachePolicy,
  workersCacheKey,
  type WorkersCachePurgeTarget,
} from "@/features/cache/workers-cache-policy";
import { postPopularityService } from "@/features/post-popularity/service/post-popularity.service";
import { getDb } from "@/lib/db";
import { indexNowVerification } from "@/features/config/seo/indexnow";
import { serverEnv } from "@/lib/env/server.env";
import { handleQueueBatch } from "@/lib/queue/queue.handler";
import { extractLocaleFromRequest } from "@/paraglide/runtime";
import { paraglideMiddleware } from "@/paraglide/server";

export { PostPublisher } from "@/lib/do/post-publisher";
export { RateLimiter } from "@/lib/do/rate-limiter";
export { PianoCoach } from "@/features/piano/server/coach";

declare module "@tanstack/react-start" {
  interface Register {
    server: {
      requestContext: {
        env: Env;
        executionCtx: ExecutionContext<unknown>;
      };
    };
  }
}

type AppProps = {
  locale: string;
};

export class App extends WorkerEntrypoint<Env, AppProps> {
  async fetch(request: Request) {
    const response = await paraglideMiddleware(request, () =>
      handler.fetch(request, {
        context: {
          env: this.env,
          executionCtx: this.ctx,
        },
      }),
    );
    return applyWorkersCachePolicy(request, response);
  }

  async purgeCache(target: WorkersCachePurgeTarget) {
    const { cache } = await import("cloudflare:workers");
    await applyWorkersCachePurge(this.ctx.cache ?? cache, target);
  }
}

export default {
  async fetch(request, env, ctx) {
    const runtime = serverEnv(env);
    const verification = indexNowVerification(request, runtime);
    if (verification) return verification;
    const locale = extractLocaleFromRequest(request);
    const response = await ctx.exports
      .App({ props: { locale } })
      .fetch(request, {
        // Cached pages name the hashed assets of the build that rendered them,
        // and a deploy removes those assets, so each build gets its own keys.
        cf: {
          cacheKey: `/_build/${__BUILD_ID__}${workersCacheKey(request.url)}`,
        },
      });
    if (
      runtime.ENVIRONMENT === "dev" ||
      new URL(request.url).hostname !== runtime.DOMAIN
    ) {
      const previewResponse = new Response(response.body, response);
      previewResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
      return previewResponse;
    }
    return response;
  },
  async queue(batch, env, ctx) {
    await handleQueueBatch(batch, env, ctx);
  },
  async scheduled(_controller, env, ctx) {
    const result = await postPopularityService.sync({
      env,
      db: getDb(env),
      executionCtx: ctx,
    });
    if (result.error) throw new Error("Post popularity sync failed");
  },
} satisfies ExportedHandler<Env>;
