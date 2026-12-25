// What a "Must" or a "Never use" rule means for one skill. The page gets each conflict and each warning from here.
// It uses the filters of the ranking, so a problem and the skill list agree. No code reads an engine message for this.

import type { MappedIntent } from "../intent/map.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { DECISION_ENTRIES } from "../tags/decisions.js";
import type { makeFilters } from "./filters.js";
import { buildMatchSource, byText, scopedTarget, type Target } from "./rules.js";

/** The snapshot for which the reasons in DECISION_ENTRIES were reviewed. */
const REVIEWED_SNAPSHOT = "repoe-poe2@a81cb43314612d1f577f0ad08f413cc8a6f92f64";

/** The reviewed reason of a tag decision for one skill, or null when the snapshot or the skill has none. */
export function reviewedDecisionReason(skillId: string, tagIds: readonly string[], decision: "add" | "uses", snapshotId: string): string | null {
  if (!snapshotId.split("|").includes(REVIEWED_SNAPSHOT)) return null;
  const reasons = DECISION_ENTRIES.filter((entry) => entry.previewVerified && entry.skillId === skillId && entry.decision === decision && tagIds.includes(entry.tagId)).map((entry) => entry.reason);
  return [...new Set(reasons)].join(" ") || null;
}

export interface SkillRule {
  kind: "must" | "never";
  /** The name that the player gave. */
  mechanic: string;
  target: Target;
}

/** The rules of the mapped intent, first each "Must" and then each "Never use". */
export function skillRules(mapped: MappedIntent, objects: ObjectSet): SkillRule[] {
  const { requiredMechanics, excludedMechanics } = mapped.hard;
  return [...requiredMechanics, ...excludedMechanics].map((rule) => ({ kind: rule.mode === "must_use" ? "must" : "never", mechanic: rule.requestedName!, target: scopedTarget(rule, objects) }));
}

/** "suggested" is a skill of the list. The others are skills that the player selected. */
export type SkillRole = "main" | "required" | "interested" | "suggested";

export interface RuleProblem {
  skillId: string;
  /** The label of the skill for the player. */
  skill: string;
  role: SkillRole;
  kind: SkillRule["kind"];
  mechanic: string;
  /**
   * How the data shows the mechanic. "tag", "build", "decision" and "text" mean that the skill has it. "build" is a build tag from a value of the data. A build tag from the skill text is "text".
   * For "Never use", "uses", "mention" and "unsure" mean that the skill stays in a list with a warning.
   * For "Must", "uses" means that the skill uses the mechanic but does not have it as its own mechanic,
   * "unsure" means that the data does not show it for certain, and "none" means that the skill does not have it.
   */
  evidence: "tag" | "build" | "decision" | "text" | "uses" | "mention" | "unsure" | "none";
  /** The reviewed reason of a tag decision. null when there is none for this snapshot. */
  reason: string | null;
  /** The player must change a choice before the preview can give a result. */
  blocking: boolean;
}

/** Each rule that this skill breaks or that needs a warning. */
export function ruleProblems(
  { skill, label, role }: { skill: SkillObject; label: string; role: SkillRole },
  rules: readonly SkillRule[],
  filters: Pick<ReturnType<typeof makeFilters>, "excluded" | "warned" | "meets" | "hasTag" | "decision" | "buildTagFact">,
  snapshotId: string,
): RuleProblem[] {
  return rules.flatMap(({ kind, mechanic, target }): RuleProblem[] => {
    const problem = (evidence: RuleProblem["evidence"], blocking = false): RuleProblem[] => {
      const decision = evidence === "decision" ? "add" : evidence === "uses" ? "uses" : null;
      const reason = decision === null ? null : reviewedDecisionReason(skill.id, target.tagIds, decision, snapshotId);
      return [{ skillId: skill.id, skill: label, role, kind, mechanic, evidence, reason, blocking }];
    };
    // The player selects an additional skill by name, so "Must" does not apply to it.
    if (kind === "must") {
      if (role !== "main" || filters.meets(skill, target)) return [];
      const decision = filters.decision(skill, target);
      return problem(decision === "unsure" || decision === "uses" ? decision : "none");
    }
    const fact = filters.buildTagFact(skill, target);
    if (filters.excluded(skill, target)) return problem(filters.hasTag(skill, target) ? "tag" : fact !== null && buildMatchSource(fact) === "data" ? "build" : fact !== null || byText(target) ? "text" : "decision", role === "main" || role === "required");
    if (filters.decision(skill, target) === "unsure") return problem("unsure");
    if (filters.warned(skill, target)) return problem(filters.decision(skill, target) === "uses" ? "uses" : "mention");
    return [];
  });
}
