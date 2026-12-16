import { createFileRoute } from "@tanstack/react-router";
import { handleAgentPost } from "@/features/posts/server/agent-post.server";

export const Route = createFileRoute("/api/agent/posts")({
  server: {
    handlers: {
      ANY: ({ request, context }) => handleAgentPost(request, context.env),
    },
  },
});
