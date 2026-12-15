import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { FriendLinksPage as FriendLinksView } from "@/features/friend-links/components/friend-links-page";
import { FriendLinksPageSkeleton } from "@/features/friend-links/components/friend-links-page-skeleton";
import { approvedFriendLinksQuery } from "@/features/friend-links/queries";
import { buildCanonicalUrl, publicPageHead } from "@/lib/seo";
import { siteDomainQuery } from "@/features/config/queries";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/friend-links")({
  component: FriendLinksPage,
  loader: async ({ context }) => {
    const [domain] = await Promise.all([
      context.queryClient.ensureQueryData(siteDomainQuery),
      context.queryClient.ensureQueryData(approvedFriendLinksQuery()),
    ]);
    const site = context.siteConfig.title;
    return {
      title: [m.seo_friends_title(), site].join(" · "),
      description: m.seo_friends_desc({ site }),
      canonicalHref: buildCanonicalUrl(domain, "/friend-links"),
    };
  },
  head: ({ loaderData }) => publicPageHead(loaderData),
  pendingComponent: FriendLinksPageSkeleton,
});

function FriendLinksPage() {
  const { data: links } = useSuspenseQuery(approvedFriendLinksQuery());

  return <FriendLinksView links={links} />;
}
