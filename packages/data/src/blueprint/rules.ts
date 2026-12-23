// The rules that connect a player word to skills (phase 2E, D-055). The blueprint and the ranking both use them.
// A modifier matches a skill only through a stat of that skill (D-090, objects/skill-effects.ts).
// A mechanic tag counts. For a keyword with a tag, a text mention without the tag follows its tag decision (rank/tag-decisions.ts).
// A preference for one of the six ailments matches the skills that can cause it and the skills that use it (D-099, mechanics/). The text alone gives no points.
// Each other keyword with no mechanic tag uses the skill text. A negative mention does not count.

import type { Mapped, MappedMechanicRule } from "../intent/map.js";
import type { WeightLevel } from "../intent/schema.js";
import { AILMENTS, type Ailment, type SkillAilments } from "../mechanics/ailments.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { EffectLine, SkillEffects } from "../objects/skill-effects.js";
import type { NegatedMentions } from "../rank/mentions.js";
import type { TagDecisions } from "../rank/tag-decisions.js";
import type { Decision } from "../tags/decisions.js";

export const LEVEL_POINTS: Readonly<Record<WeightLevel, number>> = { low: 1, medium: 2, high: 4 };
/** "added" and "uses" come from a tag decision on the skill text. "text" is for a keyword with no tag. "effect" is for a modifier.
 * "causes" is for one of the six ailments. As the match of a preference, it includes the skills that use the ailment. Such a skill has "uses". */
export type Evidence = "tag" | "effect" | "text" | "added" | "uses" | "causes";
/** Developer entries have a name that starts with this text. The list leaves them out. */
export const DEVELOPER_PREFIX = "Playtest";
export const isDeveloper = (s: SkillObject): boolean => s.displayName.startsWith(DEVELOPER_PREFIX);

const DECISION_ORDER: readonly Decision[] = ["add", "uses", "unsure", "no"];
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Target {
  keywordId: string | null;
  tagIds: string[];
  /** The modifier of a name that is an effect. Absent for a tag or a keyword. */
  modifierId?: string;
  /** Why no tag can apply. null when tagIds is not empty. */
  reason: string | null;
}

/**
 * The mechanic tags of a keyword: the tags that link to it, and the tags whose ID or display name equals its key or name.
 * The second part is for Link (the tag has no keyword) and Pack (the tag links to PackCompanion).
 */
export function mechanicTagIds(keywordId: string, objects: ObjectSet): string[] {
  const k = objects.keywords.find((x) => x.id === keywordId);
  const names = new Set([keywordId, k?.term ?? ""].filter((n) => n !== "").map((n) => n.toLowerCase()));
  return objects.tags
    .filter((t) => t.class === "mechanic" && (t.keywordId === keywordId || names.has(t.id.toLowerCase()) || (t.display !== null && names.has(t.display.toLowerCase()))))
    .map((t) => t.id)
    .sort(cmp);
}

/** The mechanic tags or the modifier of a mapped name. */
export function targetOf(m: Mapped, objects: ObjectSet): Target {
  const none = (keywordId: string | null, reason: string): Target => ({ keywordId, tagIds: [], reason });
  if (m.status !== "resolved" || m.resolvedId === null) return none(null, `The name is ${m.status}. ${m.reason ?? ""}`.trim());
  if (m.rule === "modifier") return { keywordId: null, tagIds: [], modifierId: m.resolvedId, reason: `"${m.resolvedName}" is a modifier, not a mechanic tag. The list cannot check a modifier.` };
  const tagIds = mechanicTagIds(m.resolvedId, objects);
  if (tagIds.length === 0) return none(m.resolvedId, `No mechanic tag links to the keyword "${m.resolvedId}".`);
  return { keywordId: m.resolvedId, tagIds, reason: null };
}

/** A name can be a "Must" or a "Never use" only when it has a mechanic tag. The filters cannot check another name for each skill. */
export const canBeRule = (m: Mapped, objects: ObjectSet): boolean => targetOf(m, objects).tagIds.length > 0;

/** The target of a hard requirement or an exclusion. A scope without "skills" gives no target. */
export function scopedTarget(r: MappedMechanicRule, objects: ObjectSet): Target {
  if (!r.scope.includes("skills")) return { keywordId: null, tagIds: [], reason: `The scope (${r.scope.join(", ")}) does not include skills.` };
  return targetOf(r, objects);
}

/** The same modifier, the same keyword, or a shared tag (Pack and PackCompanion). */
export const sameTarget = (a: Target, b: Target): boolean => (a.modifierId !== undefined && a.modifierId === b.modifierId) || (a.keywordId !== null && (a.keywordId === b.keywordId || a.tagIds.some((id) => b.tagIds.includes(id))));

/** A keyword with no mechanic tag works by skill text. */
export const byText = (t: Target): boolean => t.tagIds.length === 0 && t.keywordId !== null;

/** The effect links of the game data. Without them no modifier can match, so this stops and does not give an empty result. */
export function requireSkillEffects(effects: SkillEffects | undefined): SkillEffects {
  if (effects === undefined) throw new Error("The game data has no skill effect links. The tool cannot check a modifier without them.");
  return effects;
}

/** The ailment of the target, when it is one of the six with no mechanic tag. */
export const ailmentOf = (t: Target): Ailment | null => (t.tagIds.length === 0 ? (AILMENTS.find((ailment) => ailment === t.keywordId) ?? null) : null);

/** The ailment facts of the game data. Without them no skill can match, so this stops, as for the effect links. */
export function requireSkillAilments(ailments: SkillAilments | undefined): SkillAilments {
  if (ailments === undefined) throw new Error("The game data has no ailment facts. The tool cannot check an ailment preference without them.");
  return ailments;
}

export function makeMatcher(data: { negated: NegatedMentions; tagDecisions?: TagDecisions | undefined; skillEffects?: SkillEffects | undefined; skillAilments?: SkillAilments | undefined }) {
  const hasTag = (s: SkillObject, t: Target): boolean => t.tagIds.some((id) => s.tags.includes(id));
  /** The strongest tag decision for a skill without the tag. null when there is none. */
  const decision = (s: SkillObject, t: Target): Decision | null => {
    if (hasTag(s, t)) return null;
    const found = t.tagIds.map((id) => data.tagDecisions?.get(s.id)?.get(id));
    return DECISION_ORDER.find((x) => found.includes(x)) ?? null;
  };
  /** The tag, or the decision "add". Only these satisfy a requirement or remove by tag. */
  const isMechanic = (s: SkillObject, t: Target): boolean => hasTag(s, t) || decision(s, t) === "add";
  /** The skill text names the keyword and the skill does not have the tag. */
  const textOnly = (s: SkillObject, t: Target): boolean =>
    t.keywordId !== null && !hasTag(s, t) && s.keywords.some((k) => k.id === t.keywordId && k.found.some((p) => p !== "tag"));
  /** A text mention that is evidence: not only in a negation. */
  const textEvidence = (s: SkillObject, t: Target): boolean => textOnly(s, t) && !(data.negated.get(s.id)?.has(t.keywordId!) ?? false);
  /** The game texts of a skill for a modifier, also those that give no points. */
  const effectLines = (s: SkillObject, t: Target): readonly EffectLine[] => (t.modifierId === undefined ? [] : (requireSkillEffects(data.skillEffects).get(s.id)?.get(t.modifierId) ?? []));
  /**
   * Why no skill gets points for a modifier. null when at least one linked skill gives or increases it.
   * A skill can change the effect with a stat ID that the modifier does not have. So the text says only what the tool found.
   */
  const effectProblem = (skills: readonly SkillObject[], t: Target, name: string): string | null => {
    const lines = skills.flatMap((s) => effectLines(s, t));
    if (lines.some(({ helps }) => helps)) return null;
    return lines.length === 0 ? `The tool found no skill that changes ${name}.` : `The skills that the tool found only make ${name} worse.`;
  };
  /** How one skill matches a preference. match is the way that the preference scores. null when the skill does not match. */
  const matchOf = (s: SkillObject, match: Evidence | null, t: Target): Evidence | null => {
    if (match === null) return null;
    if (match === "effect") return effectLines(s, t).some(({ helps }) => helps) ? match : null;
    if (match === "causes") {
      const ailment = ailmentOf(t);
      const found = requireSkillAilments(data.skillAilments).get(s.id);
      if (ailment === null || found === undefined) return null;
      return found.causes.includes(ailment) ? "causes" : found.uses.includes(ailment) ? "uses" : null;
    }
    if (match === "text") return textEvidence(s, t) ? "text" : null;
    if (hasTag(s, t)) return "tag";
    const d = decision(s, t);
    return d === "add" ? "added" : d === "uses" ? "uses" : null;
  };
  return { hasTag, decision, isMechanic, textOnly, textEvidence, matchOf, effectLines, effectProblem };
}
