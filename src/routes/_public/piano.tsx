import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";
import "@/features/piano/piano.css";
import { buildCanonicalUrl, publicPageHead } from "@/lib/seo";
import { siteDomainQuery } from "@/features/config/queries";

export const Route = createFileRoute("/_public/piano")({
  loader: async ({ context }) => ({
    title: [
      "在线钢琴练习室｜MIDI 跟弹与 MusicXML 看谱",
      context.siteConfig.title,
    ].join(" · "),
    description:
      "在浏览器中打开钢琴练习室，导入 MIDI 或 MusicXML 乐谱，查看指法与乐谱符号解释。先试听钢琴音色，跟着瀑布流看清每个音的落键时机，再接入 MIDI 键盘分段跟弹。",
    canonicalHref: buildCanonicalUrl(
      await context.queryClient.ensureQueryData(siteDomainQuery),
      "/piano",
    ),
  }),
  head: ({ loaderData }) => publicPageHead(loaderData),
  component: PianoPage,
});
function PianoPage() {
  const [Room, setRoom] = useState<ComponentType | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (import.meta.env.SSR) return;
    let mounted = true;
    void import("@/features/piano/components/piano-room")
      .then((module) => {
        if (mounted) setRoom(() => module.default);
      })
      .catch(() => setError(true));
    return () => {
      mounted = false;
    };
  }, []);
  return Room ? (
    <Room />
  ) : (
    <section className="piano-room">
      <h1>钢琴练习室</h1>
      <p>
        导入 MIDI 或 MusicXML 乐谱，查看音符与指法，跟着瀑布流分段练习。连接
        MIDI 键盘后可以直接跟弹。
      </p>
      <p role="status">
        {error ? "练习室加载失败，请刷新页面重试。" : "正在打开练习室…"}
      </p>
      <noscript>钢琴看谱、音频播放和 MIDI 跟弹需要启用 JavaScript。</noscript>
    </section>
  );
}
