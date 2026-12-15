import { useEffect, useState } from "react";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";

export function useActiveTOC(headers: Array<TableOfContentsItem>) {
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    if (!headers.length) return;
    let frame: number | undefined;
    function update() {
      frame = undefined;
      // Keep the current section through long stretches without a heading.
      // A jumped-to heading sits 80px below the top of the viewport.
      const threshold = Math.max(88, window.innerHeight * 0.15);
      let current = headers[0].id;
      for (const header of headers) {
        const element = document.getElementById(header.id);
        if (!element) continue;
        if (element.getBoundingClientRect().top > threshold) break;
        current = header.id;
      }
      setActiveId(current);
    }
    function queueUpdate() {
      frame ??= requestAnimationFrame(update);
    }
    window.addEventListener("scroll", queueUpdate, { passive: true });
    window.addEventListener("resize", queueUpdate);
    queueUpdate();
    return () => {
      window.removeEventListener("scroll", queueUpdate);
      window.removeEventListener("resize", queueUpdate);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [headers]);
  return activeId;
}
