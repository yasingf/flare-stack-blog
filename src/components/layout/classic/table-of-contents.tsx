import { ListTree } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { FloatingPopover } from "@/components/ui/floating-popover";
import { useJumpToHeading } from "@/features/posts/components/content/use-jump-to-heading";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";
import { useActiveTOC } from "@/hooks/use-active-toc";
import { m } from "@/paraglide/messages";

export default function TableOfContents({
  headers,
}: {
  headers: Array<TableOfContentsItem>;
}) {
  const activeId = useActiveTOC(headers);
  const navRef = useRef<HTMLElement>(null);
  const mobileRef = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const jumpToHeading = useJumpToHeading();
  const panelId = useId();

  // Scroll only the sidebar, never the page the reader is moving through.
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!nav?.clientHeight || !link) return;
    const bounds = nav.getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
      nav.scrollTop += rect.top - bounds.top - nav.clientHeight / 3;
    }
  }, [activeId]);

  if (!headers.length) return null;

  const links = headers.map((node) => (
    <li key={node.id}>
      <a
        href={`#${node.id}`}
        aria-current={activeId === node.id ? "location" : undefined}
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          setAnchor(null);
          void jumpToHeading(node.id);
        }}
        className="flex items-center min-h-11 xl:min-h-0 rounded-lg xl:rounded-none border-l-2 border-transparent xl:border-border px-3 py-2 xl:py-1 text-sm xl:text-xs text-muted-foreground leading-relaxed hover:text-foreground aria-[current=location]:border-accent aria-[current=location]:text-accent aria-[current=location]:bg-accent/5 aria-[current=location]:font-medium [overflow-wrap:anywhere]"
        style={{ marginLeft: `${(node.level - 2) * 0.75}rem` }}
      >
        {node.text}
      </a>
    </li>
  ));

  return (
    <>
      <aside className="hidden xl:block absolute left-full ml-6 2xl:ml-12 top-0 h-full">
        <nav
          aria-label={m.post_toc()}
          ref={navRef}
          className="sticky top-32 w-52 2xl:w-60 max-h-[calc(100dvh-10rem)] overflow-y-auto custom-scrollbar"
        >
          <ul className="space-y-1 list-none m-0 p-0">{links}</ul>
        </nav>
      </aside>
      {headers.length > 1 && (
        <>
          <button
            type="button"
            aria-expanded={!!anchor}
            aria-controls={anchor ? panelId : undefined}
            className="xl:hidden fixed z-30 right-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-full border border-border bg-card text-foreground text-sm font-medium shadow-md"
            onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
          >
            <ListTree size={17} aria-hidden="true" />
            {m.post_toc()}
          </button>
          <FloatingPopover
            id={panelId}
            anchor={anchor}
            open={!!anchor}
            placement="top-end"
            closeOnScroll
            returnFocusOnEscape
            onDismiss={() => setAnchor(null)}
            initialFocus={() =>
              mobileRef.current?.querySelector<HTMLElement>(
                '[aria-current="location"]',
              ) ??
              mobileRef.current?.querySelector("a") ??
              null
            }
            className="xl:hidden w-[min(22rem,calc(100vw-2rem))] bg-card rounded-2xl shadow-xl border border-border p-2 overflow-y-auto overscroll-contain"
          >
            <nav
              ref={mobileRef}
              aria-label={m.post_toc()}
              className="max-h-[min(56dvh,26rem)] overflow-y-auto overscroll-contain"
            >
              <ul className="m-0 p-0 list-none">{links}</ul>
            </nav>
          </FloatingPopover>
        </>
      )}
    </>
  );
}
