// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { keepHeadingInPlace } from "./use-jump-to-heading";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function observeHeading() {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<article id="post-content"><h2 id="part">Title</h2></article>';
  const element = document.querySelector("h2")!;
  let resize: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const scroll = vi.fn();
  vi.stubGlobal("scrollTo", scroll);
  vi.stubGlobal("scrollY", 0);
  let y = 1080;
  element.getBoundingClientRect = () =>
    new DOMRect(0, y - window.scrollY, 100, 40);
  const stop = keepHeadingInPlace(element);
  return {
    scroll,
    disconnect,
    stop,
    layout: (top: number) => {
      y = top;
      resize();
    },
  };
}

it("corrects the landing position after a lazy image loads, without interrupting normal scrolling", () => {
  const { scroll, layout, disconnect } = observeHeading();
  vi.stubGlobal("scrollY", 500);
  layout(1080);
  expect(scroll).not.toHaveBeenCalled();
  layout(1424);
  expect(scroll).toHaveBeenCalledWith({ top: 1344, behavior: "instant" });
  window.dispatchEvent(new Event("wheel"));
  layout(1524);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(scroll).toHaveBeenCalledOnce();
});

it("stops correcting when the reader interacts or the loading window ends", () => {
  const first = observeHeading();
  window.dispatchEvent(new Event("touchstart"));
  first.layout(1250);
  expect(first.scroll).not.toHaveBeenCalled();
  const second = observeHeading();
  vi.advanceTimersByTime(5100);
  second.layout(1600);
  expect(second.scroll).not.toHaveBeenCalled();
  expect(second.disconnect).toHaveBeenCalledOnce();
});
