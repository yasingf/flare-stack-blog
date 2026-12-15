import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";

/**
 * Clears the sticky navbar. Post headings carry the same `scroll-margin-top`,
 * so a link that opens on a section lands where a jump does.
 */
const HEADING_SCROLL_OFFSET_PX = 80;

function headingTop(element: HTMLElement) {
  return (
    element.getBoundingClientRect().top +
    window.scrollY -
    HEADING_SCROLL_OFFSET_PX
  );
}

// Older posts contain lazy images without intrinsic sizes. If one loads
// during a jump, the original scroll destination can be several screens off.
// Track the heading's document coordinate, not the ongoing smooth scroll.
export function keepHeadingInPlace(element: HTMLElement) {
  const article = element.closest("#post-content");
  if (!article || typeof ResizeObserver === "undefined") return;
  let top = headingTop(element);
  const events = new AbortController();
  const observer = new ResizeObserver(() => {
    if (!element.isConnected || events.signal.aborted) return;
    const next = headingTop(element);
    if (Math.abs(top - next) < 1) return;
    top = next;
    window.scrollTo({ top, behavior: "instant" });
  });
  observer.observe(article);
  const timer = window.setTimeout(stop, 5000);
  function stop() {
    events.abort();
    observer.disconnect();
    window.clearTimeout(timer);
  }
  // Never pull the reader back after they take over or leave the page.
  for (const event of [
    "pointerdown",
    "touchstart",
    "wheel",
    "keydown",
    "popstate",
    "resize",
  ]) {
    window.addEventListener(event, stop, {
      passive: true,
      capture: true,
      signal: events.signal,
    });
  }
  return stop;
}

/**
 * Puts a heading's id in the URL without a history entry, then scrolls the
 * heading just below the navbar. `stillWanted` lets a caller drop a jump that
 * a newer one replaced while the URL was updating.
 */
export function useJumpToHeading() {
  const navigate = useNavigate();
  const cancelCorrection = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelCorrection.current?.(), []);
  return useCallback(
    async (id: string, stillWanted: () => boolean = () => true) => {
      const element = document.getElementById(id);
      if (!element) return;
      await navigate({
        hash: id,
        replace: true,
        resetScroll: false,
        hashScrollIntoView: false,
        state: (previous) => previous,
      });
      if (!stillWanted() || !element.isConnected) return;
      element.focus({ preventScroll: true });
      cancelCorrection.current?.();
      cancelCorrection.current = keepHeadingInPlace(element);
      window.scrollTo({
        top: headingTop(element),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    },
    [navigate],
  );
}
