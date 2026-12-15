// Tag display names as extra names for a keyword (D-041).
// A 2A tag object holds a display text and a keyword link. gem_tags.json key chaining = [Chain|Chaining] gives
// tag.display "Chaining" and tag.keywordId "Chain". A player can type "Chaining", so the mapper takes it as a name of Chain.

import type { ObjectSet } from "../objects/schemas.js";

export interface TwinName {
  /** The display name, as in the tag object. */
  display: string;
  /** The keyword IDs that this display name can reach, sorted. */
  keywordIds: string[];
  /** same-display: two or more tags give the name to different keywords. other-keyword-name: the name is also a name of another mechanic keyword. */
  kind: "same-display" | "other-keyword-name";
}

export interface TagDisplayInfo {
  /** Lower-case display name to the keyword IDs. Only keywords in the mechanic set. */
  names: Map<string, Set<string>>;
  /** The display names that are new: no mechanic keyword has this name (ignoring case). Sorted. */
  added: string[];
  /** The display names that are the same as a name of the keyword itself (ignoring case). They add nothing. Sorted. */
  same: string[];
  twins: TwinName[];
}

/**
 * @param mechanicNames lower-case name to the mechanic keyword IDs that carry it (the key and the term).
 */
export function tagDisplayInfo(objects: ObjectSet, mechanicNames: ReadonlyMap<string, ReadonlySet<string>>): TagDisplayInfo {
  const mechanicIds = new Set<string>();
  for (const s of mechanicNames.values()) for (const id of s) mechanicIds.add(id);
  const names = new Map<string, Set<string>>();
  const display = new Map<string, string>();
  // Only tags of class mechanic. The kind markers (Support, Lineage) are not mechanics.
  for (const t of objects.tags) {
    if (t.class !== "mechanic" || t.keywordId === null || t.display === null || t.display.trim() === "" || !mechanicIds.has(t.keywordId)) continue;
    const l = t.display.toLowerCase();
    const s = names.get(l) ?? new Set<string>();
    s.add(t.keywordId);
    names.set(l, s);
    if (!display.has(l)) display.set(l, t.display);
  }
  const added: string[] = [];
  const same: string[] = [];
  const twins: TwinName[] = [];
  for (const [l, ids] of [...names].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const shown = display.get(l)!;
    const own = mechanicNames.get(l);
    if (ids.size > 1) twins.push({ display: shown, keywordIds: [...ids].sort(), kind: "same-display" });
    if (own === undefined) {
      added.push(shown);
    } else if ([...ids].every((id) => own.has(id)) && own.size === ids.size) {
      same.push(shown);
    } else {
      twins.push({ display: shown, keywordIds: [...new Set([...ids, ...own])].sort(), kind: "other-keyword-name" });
    }
  }
  return { names, added, same, twins };
}
