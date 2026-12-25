import { describe, expect, it } from "vitest";
import { BUILD_TAG_GROUPS, groupOf } from "../../data/src/build-tags/groups.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { mechanicSearch } from "./suggestions.js";

describe("the groups of the preference menu", () => {
  it("have each name of the search, and no name that the search does not offer", () => {
    const offered = new Set(mechanicSearch(loadLocalPreviewData()).search.map(({ name }) => name));
    expect([...offered].filter((name) => groupOf(name) === undefined)).toEqual([]);
    expect(BUILD_TAG_GROUPS.flatMap(({ names }) => names as readonly string[]).filter((name) => !offered.has(name))).toEqual([]);
    const all = BUILD_TAG_GROUPS.flatMap(({ names }) => names as readonly string[]);
    expect(new Set(all).size).toBe(all.length);
    // The 344 names before the build tags, and the 15 build tags.
    expect(offered.size).toBe(359);
  });
});
