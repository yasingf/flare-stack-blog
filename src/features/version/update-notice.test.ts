import { describe, expect, it } from "vitest";
import { ms } from "@/lib/duration";
import {
  ignoreUpdateNotice,
  recordUpdateNoticeShown,
  shouldShowUpdateNotice,
  UPDATE_NOTICE_STORAGE_KEY,
} from "./update-notice";

type NoticeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function createMemoryStorage(): NoticeStorage & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

describe("update notice", () => {
  const prior = "1".repeat(40);
  const current = "2".repeat(40);
  const next = "3".repeat(40);
  it("shows a new blog commit immediately", () => {
    const storage = createMemoryStorage();
    recordUpdateNoticeShown(storage, prior, 1_000);

    expect(shouldShowUpdateNotice(storage, current, 2_000)).toBe(true);
  });

  it("shows the same commit at most once per day", () => {
    const storage = createMemoryStorage();
    recordUpdateNoticeShown(storage, current, 1_000);

    expect(shouldShowUpdateNotice(storage, current, 2_000)).toBe(false);
    expect(shouldShowUpdateNotice(storage, current, 1_000 + ms("1d") + 1)).toBe(
      true,
    );
  });

  it("ignores only the selected commit", () => {
    const storage = createMemoryStorage();
    recordUpdateNoticeShown(storage, current, 1_000);
    ignoreUpdateNotice(storage, current);

    expect(shouldShowUpdateNotice(storage, current, 1_000 + ms("2d"))).toBe(
      false,
    );
    expect(shouldShowUpdateNotice(storage, next, 2_000)).toBe(true);
  });

  it("preserves ignore state when a manual check shows the same commit", () => {
    const storage = createMemoryStorage();
    recordUpdateNoticeShown(storage, current, 1_000);
    ignoreUpdateNotice(storage, current);

    recordUpdateNoticeShown(storage, current, 2_000);

    expect(shouldShowUpdateNotice(storage, current, 2_000 + ms("2d"))).toBe(
      false,
    );
  });

  it("removes damaged state and allows the notice", () => {
    const storage = createMemoryStorage();
    storage.values.set(UPDATE_NOTICE_STORAGE_KEY, "not json");

    expect(shouldShowUpdateNotice(storage, current, 1_000)).toBe(true);
    expect(storage.values.has(UPDATE_NOTICE_STORAGE_KEY)).toBe(false);
  });
});
