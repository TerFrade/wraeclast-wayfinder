// The rules that connect a player word to skills (phase 2E, D-055). The blueprint and the ranking both use them.
// A mechanic tag counts. For a keyword with a tag, a text mention without the tag follows its tag decision (rank/tag-decisions.ts).
// A keyword with no mechanic tag uses the skill text. A negative mention does not count.

import type { Mapped, MappedMechanicRule } from "../intent/map.js";
import type { WeightLevel } from "../intent/schema.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { NegatedMentions } from "../rank/mentions.js";
import type { TagDecisions } from "../rank/tag-decisions.js";
import type { Decision } from "../tags/decisions.js";

export const LEVEL_POINTS: Readonly<Record<WeightLevel, number>> = { low: 1, medium: 2, high: 4 };
/** "added" and "uses" come from a tag decision on the skill text. "text" is for a keyword with no tag. */
export type Evidence = "tag" | "skill-kind" | "text" | "added" | "uses";
export const SKILL_KIND_LABEL = "matches the kind of skill";
/** Developer entries have a name that starts with this text. The list leaves them out. */
export const DEVELOPER_PREFIX = "Playtest";
export const isDeveloper = (s: SkillObject): boolean => s.displayName.startsWith(DEVELOPER_PREFIX);

const DECISION_ORDER: readonly Decision[] = ["add", "uses", "unsure", "no"];
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Target {
  keywordId: string | null;
  tagIds: string[];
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

/** The mechanic tags of a mapped name. */
export function targetOf(m: Mapped, objects: ObjectSet): Target {
  const none = (keywordId: string | null, reason: string): Target => ({ keywordId, tagIds: [], reason });
  if (m.status !== "resolved" || m.resolvedId === null) return none(null, `The name is ${m.status}. ${m.reason ?? ""}`.trim());
  if (m.rule === "modifier") return none(null, `"${m.resolvedName}" is a modifier, not a mechanic tag. The list cannot check a modifier.`);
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

/** A modifier preference matches tags whose names occur in the resolved modifier name. */
export function preferenceTarget(m: Mapped, objects: ObjectSet): Target {
  if (m.rule !== "modifier" || m.resolvedName === null) return targetOf(m, objects);
  const words = (name: string): string => (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
  const name = ` ${words(m.resolvedName)} `;
  const tagIds = objects.tags.filter((tag) => tag.class === "mechanic" && [tag.id, tag.display].some((alias) => {
    const term = alias === null ? "" : words(alias);
    return term.length > 0 && name.includes(` ${term} `);
  })).map((tag) => tag.id).sort(cmp);
  return { keywordId: null, tagIds, reason: tagIds.length === 0 ? `No skill tag matches the modifier "${m.resolvedName}".` : null };
}

/** The same keyword, or a shared tag (Pack and PackCompanion). */
export const sameTarget = (a: Target, b: Target): boolean => a.keywordId !== null && (a.keywordId === b.keywordId || a.tagIds.some((id) => b.tagIds.includes(id)));

/** A keyword with no mechanic tag works by skill text. */
export const byText = (t: Target): boolean => t.tagIds.length === 0 && t.keywordId !== null;

export function makeMatcher(data: { negated: NegatedMentions; tagDecisions?: TagDecisions | undefined }) {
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
  /** How one skill matches a preference. match is the way that the preference scores. null when the skill does not match. */
  const matchOf = (s: SkillObject, match: Evidence | null, t: Target): Evidence | null => {
    if (match === null) return null;
    if (match === "skill-kind") return t.tagIds.length > 0 && t.tagIds.every((id) => s.tags.includes(id)) ? match : null;
    if (match === "text") return textEvidence(s, t) ? "text" : null;
    if (hasTag(s, t)) return "tag";
    const d = decision(s, t);
    return d === "add" ? "added" : d === "uses" ? "uses" : null;
  };
  return { hasTag, decision, isMechanic, textOnly, textEvidence, matchOf };
}
