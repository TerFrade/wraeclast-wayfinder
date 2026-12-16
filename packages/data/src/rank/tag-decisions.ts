// The tag decisions of phase 2D for the ranking. The single source is tags/: tagGaps finds each difference A, decide gives its decision.

import type { ObjectSet } from "../objects/schemas.js";
import type { LoadedSnapshotSet } from "../set.js";
import { decide, type Decision } from "../tags/decisions.js";
import { tagGapInput, tagGaps } from "../tags/tag-gaps.js";

/** Skill ID to tag ID to the decision. Only skills that name the tag keyword in their text and lack the tag have an entry. */
export type TagDecisions = ReadonlyMap<string, ReadonlyMap<string, Decision>>;

export function loadTagDecisions(set: LoadedSnapshotSet, objects: ObjectSet): TagDecisions {
  const out = new Map<string, Map<string, Decision>>();
  for (const gap of tagGaps(tagGapInput(set, objects))) {
    for (const d of gap.textWithoutTag) out.set(d.skillId, (out.get(d.skillId) ?? new Map<string, Decision>()).set(gap.tagId, decide(gap.tagId, d)));
  }
  return out;
}
