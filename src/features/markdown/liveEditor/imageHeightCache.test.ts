// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getImageHeight,
  IMAGE_HEIGHT_CACHE_STORAGE_KEY,
  imageHeightKey,
  MAX_IMAGE_HEIGHT_CACHE_ENTRIES,
  resetImageHeightCacheForTest,
  setImageHeight,
} from "./imageHeightCache";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("imageHeightCache (bounded LRU + localStorage persistence)", () => {
  let memStorage: Storage;

  beforeEach(() => {
    vi.restoreAllMocks();
    memStorage = createMemoryStorage();
    vi.stubGlobal("localStorage", memStorage);
    Object.defineProperty(window, "localStorage", {
      value: memStorage,
      configurable: true,
      writable: true,
    });
    resetImageHeightCacheForTest();
  });

  it("persists rounded heights across simulated restarts", () => {
    const key = imageHeightKey("asset://img-1.png", null);
    setImageHeight(key, 412.6);
    expect(getImageHeight(key)).toBe(413);

    // Simulate cold restart: wipe in-memory state, keep localStorage intact.
    resetImageHeightCacheForTest();
    expect(getImageHeight(key)).toBe(413);
  });

  it("evicts least-recently-used entries beyond the 200-entry cap while keeping recently read items", () => {
    const firstKey = imageHeightKey("img-0", null);
    setImageHeight(firstKey, 100);
    for (let i = 1; i < MAX_IMAGE_HEIGHT_CACHE_ENTRIES; i++) {
      setImageHeight(imageHeightKey(`img-${i}`, null), 100 + i);
    }
    // Touch img-0 so img-1 becomes the oldest entry.
    expect(getImageHeight(firstKey)).toBe(100);

    setImageHeight(imageHeightKey("img-overflow", null), 500);
    expect(getImageHeight(firstKey)).toBe(100);
    expect(getImageHeight(imageHeightKey("img-1", null))).toBeUndefined();
    expect(getImageHeight(imageHeightKey("img-overflow", null))).toBe(500);

    resetImageHeightCacheForTest();
    expect(getImageHeight(firstKey)).toBe(100);
    expect(getImageHeight(imageHeightKey("img-1", null))).toBeUndefined();
  });

  it("handles corrupted storage JSON and filters invalid heights without throwing", () => {
    memStorage.setItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY, "{not-valid-json");
    expect(getImageHeight("anything|auto")).toBeUndefined();

    resetImageHeightCacheForTest();
    memStorage.setItem(
      IMAGE_HEIGHT_CACHE_STORAGE_KEY,
      JSON.stringify([
        ["bad-neg|auto", -10],
        ["bad-zero|auto", 0],
        ["bad-nan|auto", null],
        ["valid|360", 240.4],
      ]),
    );
    expect(getImageHeight("bad-neg|auto")).toBeUndefined();
    expect(getImageHeight("bad-zero|auto")).toBeUndefined();
    expect(getImageHeight("bad-nan|auto")).toBeUndefined();
    expect(getImageHeight("valid|360")).toBe(240);
  });

  it("keeps oversized data: URI heights in memory only without persisting them to localStorage", () => {
    const bigDataUri = "data:image/png;base64," + "A".repeat(400);
    const key = imageHeightKey(bigDataUri, null);
    setImageHeight(key, 320);
    expect(getImageHeight(key)).toBe(320);
    expect(memStorage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY)).toBeNull();
  });

  it("skips redundant localStorage writes when setting the same rounded height", () => {
    const spy = vi.spyOn(memStorage, "setItem");
    const key = imageHeightKey("img-same", null);
    setImageHeight(key, 300.2);
    expect(spy).toHaveBeenCalledTimes(1);
    setImageHeight(key, 300.4); // both round to 300
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
