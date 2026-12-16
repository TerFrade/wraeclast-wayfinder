// Skill ranking (phase 2D, D-048). It ranks the skill objects (active and spirit) from a mapped Build Intent. It does not rank supports.
// A mechanic tag counts. For a keyword with a tag, a text mention without the tag follows its tag decision (tag-decisions.ts).
// A mention with no decision is "text mention, not proof": it gives no score and removes nothing.
// A preference whose keyword has no mechanic tag scores by skill text (weaker evidence). A negative mention does not count.
// An exclusion of a keyword with no mechanic tag removes by skill text.
// Order of the steps: the locked main skill leaves the pool, then exclusions, then hard requirements, then the weapon filter, then scores.
// The output is a pure function of the mapped intent, the object set and the options. It has no timestamp.

import type { Mapped, MappedIntent, MappedMechanicRule } from "../intent/map.js";
import type { WeightLevel } from "../intent/schema.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { Decision } from "../tags/decisions.js";
import type { NegatedMentions } from "./mentions.js";
import { skillNeeds, weaponName, type AscendancyLinks, type ItemSources } from "./needs.js";
import type { TagDecisions } from "./tag-decisions.js";
import { WEAPON_SOURCE_LABEL, weaponAnswer, type ItemGrants, type WeaponAnswer, type WeaponLists, type WeaponRequirements, type WeaponSource, type WeaponState } from "./weapons.js";

/** Version of the ranking output. Change it when a field or a rule changes. */
export const RANKING_SCHEMA_VERSION = "2d.5";
export const LEVEL_POINTS: Readonly<Record<WeightLevel, number>> = { low: 1, medium: 2, high: 4 };
export const DEFAULT_TOP = 15;
export const TEXT_MATCH_LABEL = "text match (no tag exists), weaker evidence";
/** "added" and "uses" come from a tag decision on the skill text. "text" is for a keyword with no tag. */
export type Evidence = "tag" | "text" | "added" | "uses";
export const EVIDENCE_LABEL: Readonly<Record<Exclude<Evidence, "tag">, string>> = { text: TEXT_MATCH_LABEL, added: "added from skill text", uses: "uses it (from skill text)" };
/** Developer entries have a name that starts with this text. The list leaves them out. */
const DEVELOPER_PREFIX = "Playtest";
const DECISION_ORDER: readonly Decision[] = ["add", "uses", "unsure", "no"];

export interface RankPreference {
  requestedName: string;
  level: WeightLevel;
  points: number;
  used: boolean;
  /** How the preference matches. null when not used. */
  evidence: Evidence | null;
  keywordId: string | null;
  tagIds: string[];
  /** Why the list does not use the preference. null when used. */
  reason: string | null;
}

export interface RankExclusion {
  requestedName: string;
  applied: boolean;
  keywordId: string | null;
  tagIds: string[];
  /** "tag": removes by tag. "text": the keyword has no mechanic tag, so it removes by skill text. null when not applied. */
  evidence: Evidence | null;
  /** Skills that the exclusion removes. */
  removed: number;
  /** The names that the skill text removes (no tag exists, or decision "add"), each one time, sorted by name. */
  removedNames: { name: string; count: number }[];
  /** Ranked skills (shown or not) that stay with a text mention warning. */
  keptWithWarning: number;
  reason: string | null;
}

export interface RankRequirement {
  requestedName: string;
  applied: boolean;
  keywordId: string | null;
  tagIds: string[];
  /** Skills that are left after the exclusions and do not have the tag. */
  dropped: number;
  /** The part of dropped that has a text mention. */
  droppedWithTextMention: number;
  reason: string | null;
}

export interface RankMatch {
  preference: string;
  points: number;
  evidence: Evidence;
}

export interface RankWeapon {
  /** The required weapon type. null when the Build Intent requires none. */
  weaponTypeId: string | null;
  applied: boolean;
  reason: string | null;
  /** Counts of the skills that are left after the exclusions and the hard requirements. */
  usable: number;
  notUsable: number;
  unknown: number;
}

export interface RankRow {
  id: string;
  name: string;
  kind: SkillObject["kind"];
  /** null for the locked main skill. It has no score. */
  score: number | null;
  matches: RankMatch[];
  /** null when the weapon filter is not applied. A ranked row is never "not-usable". */
  weapon: WeaponState | null;
  /** Where the weapon answer came from. null when there is no answer. */
  weaponSource: WeaponSource | null;
  /** What the skill needs. Display only. */
  needs: string[];
  warnings: string[];
}

export interface Ranking {
  rankingSchemaVersion: typeof RANKING_SCHEMA_VERSION;
  snapshot: MappedIntent["snapshot"];
  /** Parts of the Build Intent that this list does not apply. */
  notApplied: string[];
  /** The blocking entries of the mapper report. */
  blocking: string[];
  locked: RankRow | null;
  /** Why a required main skill is not in the locked row. null when there is nothing to say. */
  lockedProblem: string | null;
  preferences: RankPreference[];
  exclusions: RankExclusion[];
  requirements: RankRequirement[];
  weapon: RankWeapon;
  counts: {
    skills: number;
    /** Developer entries that are not in the list. */
    developerSkills: number;
    removedByExclusions: number;
    keptWithExclusionWarning: number;
    droppedByRequirements: number;
    droppedByRequirementsWithTextMention: number;
    ranked: number;
    shown: number;
    /** Skills that are not shown and have the same score as the last shown row. */
    sameScoreNotShown: number;
  };
  rows: RankRow[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface Target {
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
function targetOf(m: Mapped, objects: ObjectSet): Target {
  const none = (keywordId: string | null, reason: string): Target => ({ keywordId, tagIds: [], reason });
  if (m.status !== "resolved" || m.resolvedId === null) return none(null, `The name is ${m.status}. ${m.reason ?? ""}`.trim());
  if (m.rule === "modifier") return none(null, `"${m.resolvedName}" is a modifier, not a mechanic tag. The list cannot check a modifier.`);
  const tagIds = mechanicTagIds(m.resolvedId, objects);
  if (tagIds.length === 0) return none(m.resolvedId, `No mechanic tag links to the keyword "${m.resolvedId}".`);
  return { keywordId: m.resolvedId, tagIds, reason: null };
}

export function rankSkills(mapped: MappedIntent, objects: ObjectSet, options: { negated: NegatedMentions; tagDecisions?: TagDecisions; top?: number; weaponRequirements?: WeaponRequirements; weaponLists?: WeaponLists; itemGrants?: ItemGrants; ascendancyLinks?: AscendancyLinks; itemSources?: ItemSources }): Ranking {
  const top = options.top ?? DEFAULT_TOP;
  if (!Number.isInteger(top) || top < 1) throw new Error("top must be a whole number of 1 or more.");

  const hasTag = (s: SkillObject, t: Target): boolean => t.tagIds.some((id) => s.tags.includes(id));
  /** The strongest tag decision for a skill without the tag. null when there is none. */
  const decision = (s: SkillObject, t: Target): Decision | null => {
    if (hasTag(s, t)) return null;
    const found = t.tagIds.map((id) => options.tagDecisions?.get(s.id)?.get(id));
    return DECISION_ORDER.find((x) => found.includes(x)) ?? null;
  };
  /** The tag, or the decision "add". Only these satisfy a requirement or remove by tag. */
  const isMechanic = (s: SkillObject, t: Target): boolean => hasTag(s, t) || decision(s, t) === "add";
  /** The skill text names the keyword and the skill does not have the tag. */
  const textOnly = (s: SkillObject, t: Target): boolean =>
    t.keywordId !== null && !hasTag(s, t) && s.keywords.some((k) => k.id === t.keywordId && k.found.some((p) => p !== "tag"));
  /** A text mention that is evidence: not only in a negation. */
  const textEvidence = (s: SkillObject, t: Target): boolean => textOnly(s, t) && !(options.negated.get(s.id)?.has(t.keywordId!) ?? false);

  const main = mapped.hard.mainSkill;
  const lockedSkill = main.mode === "must_use" && main.resolvedId !== null ? objects.skills.find((s) => s.id === main.resolvedId) : undefined;
  const lockedProblem = main.mode === "must_use" && lockedSkill === undefined ? `The list did not lock the main skill "${main.requestedName}": ${main.reason ?? `the status is ${main.status}.`} The list does not replace it.` : null;

  const scoped = (r: MappedMechanicRule): Target & { inScope: boolean } => {
    const inScope = r.scope.includes("skills");
    const t = targetOf(r, objects);
    return inScope ? { ...t, inScope } : { keywordId: null, tagIds: [], reason: `The scope (${r.scope.join(", ")}) does not include skills.`, inScope };
  };
  const excl = mapped.hard.excludedMechanics.map((r) => ({ name: r.requestedName!, t: scoped(r) }));
  const reqs = mapped.hard.requiredMechanics.map((r) => ({ name: r.requestedName!, t: scoped(r) }));

  /** A keyword with a mechanic tag removes by tag. A keyword with no mechanic tag removes by skill text. */
  const byText = (t: Target): boolean => t.tagIds.length === 0 && t.keywordId !== null;
  /** The quality text is the only text that names the keyword. It never removes a skill. */
  const qualityOnly = (s: SkillObject, t: Target): boolean => s.keywords.some((k) => k.id === t.keywordId && k.found.every((p) => p === "tag" || p === "quality-text"));
  const excluded = (s: SkillObject, t: Target): boolean => (byText(t) ? textEvidence(s, t) && !qualityOnly(s, t) : isMechanic(s, t));
  /** The skill stays for this exclusion, but the list warns. */
  const warned = (s: SkillObject, t: Target): boolean => {
    if (byText(t)) return textEvidence(s, t) && qualityOnly(s, t);
    const d = decision(s, t);
    return d === null ? textOnly(s, t) : d === "uses";
  };
  const unsureNote = (s: SkillObject, t: Target, name: string): string[] => (decision(s, t) === "unsure" ? [`unsure: ${name}`] : []);

  const isDeveloper = (s: SkillObject): boolean => s.displayName.startsWith(DEVELOPER_PREFIX);
  const listed = objects.skills.filter((s) => !isDeveloper(s));
  const pool = listed.filter((s) => s !== lockedSkill);
  const afterExclusions = pool.filter((s) => !excl.some((x) => excluded(s, x.t)));
  const afterRequirements = afterExclusions.filter((s) => reqs.every((r) => r.t.tagIds.length === 0 || isMechanic(s, r.t)));
  const dropped = afterExclusions.filter((s) => !afterRequirements.includes(s));

  const hardWeapon = mapped.hard.weapon;
  const weaponId = hardWeapon.mode === "must_use" ? hardWeapon.resolvedId : null;
  const weaponTypeIds = new Set(objects.weaponTypes.map((w) => w.id));
  const answerOf = (s: SkillObject): WeaponAnswer | null => (weaponId === null ? null : weaponAnswer(s, weaponId, needsData));
  const needsData = { requirements: options.weaponRequirements ?? new Map(), lists: options.weaponLists ?? new Map(), grants: options.itemGrants ?? new Map(), links: options.ascendancyLinks ?? new Map(), sources: options.itemSources ?? new Map(), weaponTypeIds };
  const states = new Map(afterRequirements.map((s) => [s, answerOf(s)]));
  const ranked = afterRequirements.filter((s) => states.get(s)?.state !== "not-usable");
  const stateCount = (w: WeaponState): number => [...states.values()].filter((x) => x?.state === w).length;
  const weapon: RankWeapon = {
    weaponTypeId: weaponId,
    applied: weaponId !== null,
    reason:
      weaponId !== null ? null
      : hardWeapon.mode === "must_use" ? `The weapon "${hardWeapon.requestedName}" is ${hardWeapon.status}.`
      : hardWeapon.mode === "must_not_use" ? `The list does not apply the excluded weapon "${hardWeapon.requestedName}".`
      : "The Build Intent requires no weapon.",
    usable: stateCount("usable"),
    notUsable: stateCount("not-usable"),
    unknown: stateCount("unknown"),
  };

  const named = (keywordId: string): boolean => listed.some((k) => textEvidence(k, { keywordId, tagIds: [], reason: null }));
  /** The same keyword, or a shared tag (Pack and PackCompanion). */
  const sameTarget = (a: Target, b: Target): boolean => a.keywordId !== null && (a.keywordId === b.keywordId || a.tagIds.some((id) => b.tagIds.includes(id)));
  const preferences: (RankPreference & { t: Target })[] = mapped.preferences.mechanics.map((p) => {
    const t = targetOf(p, objects);
    let evidence: Evidence | null = t.tagIds.length > 0 ? "tag" : null;
    let reason = t.reason;
    if (excl.some((x) => sameTarget(t, x.t))) {
      evidence = null;
      reason = `The Build Intent also excludes the keyword "${t.keywordId}".`;
    } else if (evidence === null && t.keywordId !== null) {
      // No mechanic tag exists for the keyword. The skill text is the only evidence. A modifier has no keywordId.
      if (named(t.keywordId)) {
        evidence = "text";
        reason = null;
      } else reason = `${reason} ${listed.some((k) => textOnly(k, t)) ? "Each skill text that names it is a negative mention." : "No skill text names it."}`;
    }
    return { requestedName: p.requestedName!, level: p.weight, points: LEVEL_POINTS[p.weight], used: evidence !== null, evidence, keywordId: t.keywordId, tagIds: t.tagIds, reason, t };
  });
  /** How one skill matches a used preference. null when it does not. */
  const matchOf = (s: SkillObject, w: (typeof preferences)[number]): Evidence | null => {
    if (w.evidence === "text") return textEvidence(s, w.t) ? "text" : null;
    if (hasTag(s, w.t)) return "tag";
    const d = decision(s, w.t);
    return d === "add" ? "added" : d === "uses" ? "uses" : null;
  };
  // Two names can reach one keyword. It counts one time, with the highest level.
  for (const w of preferences) {
    if (!w.used) continue;
    const same = preferences.filter((o) => o.used && sameTarget(o.t, w.t)).sort((a, b) => b.points - a.points)[0]!;
    if (same !== w) {
      w.used = false;
      w.evidence = null;
      w.reason = `"${same.requestedName}" names the same mechanic as "${w.requestedName}". The mechanic counts one time.`;
    }
  }

  const textWarnings = (s: SkillObject): string[] => [
    ...excl.filter((x) => warned(s, x.t)).map((x) => (decision(s, x.t) === "uses" ? `WARNING: the skill uses excluded "${x.name}" (from skill text). The list keeps it. Check it.` : `WARNING: ${byText(x.t) ? "only the quality text" : "the text"} mentions excluded "${x.name}". The skill has no tag for it. Check it.`)),
    ...new Set([...excl.flatMap((x) => unsureNote(s, x.t, x.name)), ...preferences.filter((w) => w.used).flatMap((w) => unsureNote(s, w.t, w.requestedName))]),
    // A preference that has a keyword gets the mention note, also when no tag can score it.
    // A keyword that scores by text shows as a match, not as a warning.
    ...[...new Set(preferences.filter((w) => decision(s, w.t) === null && textEvidence(s, w.t) && !preferences.some((o) => o.evidence === "text" && o.keywordId === w.keywordId)).map((w) => `text mention, not proof: ${w.requestedName}`))],
  ];

  const scored = ranked.map((s): RankRow => {
    const hits = preferences.flatMap((w) => {
      const evidence = w.used ? matchOf(s, w) : null;
      return evidence === null ? [] : [{ preference: w.requestedName, points: w.points, evidence }];
    });
    return { id: s.id, name: s.displayName, kind: s.kind, score: hits.reduce((n, m) => n + m.points, 0), matches: hits, weapon: states.get(s)?.state ?? null, weaponSource: states.get(s)?.source ?? null, needs: skillNeeds(s, needsData), warnings: textWarnings(s) };
  });
  scored.sort((a, b) => b.score! - a.score! || cmp(a.name, b.name) || cmp(a.id, b.id));
  const rows = scored.slice(0, top);
  const last = rows[rows.length - 1];

  let locked: RankRow | null = null;
  if (lockedSkill !== undefined) {
    const answer = answerOf(lockedSkill);
    const lockedWeapon = answer?.state ?? null;
    const warnings = [
      ...(lockedWeapon === "not-usable" ? [`CONFLICT: the skill is not usable with the weapon type "${weaponId}" (source: ${WEAPON_SOURCE_LABEL[answer!.source!]}). The list keeps your main skill. Change one of the two.`] : []),
      ...excl.filter((x) => excluded(lockedSkill, x.t)).map((x) => `CONFLICT: the skill ${byText(x.t) ? "text names" : hasTag(lockedSkill, x.t) ? "has the tag of" : "has, from its text,"} excluded "${x.name}". The list keeps your main skill. Change one of the two.`),
      ...reqs.filter((r) => r.t.tagIds.length > 0 && !isMechanic(lockedSkill, r.t)).map((r) => `CONFLICT: the skill does not have the tag of required "${r.name}". The list keeps your main skill. Change one of the two.`),
      ...textWarnings(lockedSkill),
    ];
    locked = { id: lockedSkill.id, name: lockedSkill.displayName, kind: lockedSkill.kind, score: null, matches: [], weapon: lockedWeapon, weaponSource: answer?.source ?? null, needs: skillNeeds(lockedSkill, needsData), warnings };
  }

  const namesOf = (list: SkillObject[]): { name: string; count: number }[] => [...new Set(list.map((s) => s.displayName))].sort(cmp).map((name) => ({ name, count: list.filter((s) => s.displayName === name).length }));

  const notApplied = [
    "The list does not filter by class or ascendancy.",
    ...(weapon.applied ? [] : ["The list does not filter by weapon. A listed skill can need a weapon that you do not use."]),
    "The list does not apply the Unarmed state, the manual combat action limit, the playstyle or the inspiration skills.",
  ];

  return {
    rankingSchemaVersion: RANKING_SCHEMA_VERSION,
    snapshot: mapped.snapshot,
    notApplied,
    blocking: mapped.report.filter((e) => e.blocking).map((e) => `${e.path} "${e.requestedName}": ${e.status}. ${e.reason ?? e.note ?? ""}`.trim()),
    locked,
    lockedProblem,
    preferences: preferences.map(({ t: _t, ...w }) => ({ ...w, tagIds: w.evidence === "tag" ? w.tagIds : [] })),
    exclusions: excl.map((x): RankExclusion => {
      const removed = pool.filter((s) => excluded(s, x.t));
      const evidence: Evidence | null = x.t.tagIds.length > 0 ? "tag" : byText(x.t) ? "text" : null;
      return {
        requestedName: x.name,
        applied: evidence !== null,
        keywordId: x.t.keywordId,
        tagIds: x.t.tagIds,
        evidence,
        removed: removed.length,
        removedNames: namesOf(removed.filter((s) => !hasTag(s, x.t))),
        keptWithWarning: ranked.filter((s) => warned(s, x.t)).length,
        reason: evidence === null ? x.t.reason : null,
      };
    }),
    requirements: reqs.map((r) => {
      const out = r.t.tagIds.length === 0 ? [] : afterExclusions.filter((s) => !isMechanic(s, r.t));
      return { requestedName: r.name, applied: r.t.tagIds.length > 0, keywordId: r.t.keywordId, tagIds: r.t.tagIds, dropped: out.length, droppedWithTextMention: out.filter((s) => textOnly(s, r.t) && decision(s, r.t) !== "no").length, reason: r.t.reason };
    }),
    weapon,
    counts: {
      skills: objects.skills.length,
      developerSkills: objects.skills.length - listed.length,
      removedByExclusions: pool.length - afterExclusions.length,
      keptWithExclusionWarning: ranked.filter((s) => excl.some((x) => warned(s, x.t))).length,
      droppedByRequirements: dropped.length,
      droppedByRequirementsWithTextMention: dropped.filter((s) => reqs.some((r) => r.t.tagIds.length > 0 && !isMechanic(s, r.t) && textOnly(s, r.t) && decision(s, r.t) !== "no")).length,
      ranked: ranked.length,
      shown: rows.length,
      sameScoreNotShown: last === undefined ? 0 : scored.slice(rows.length).filter((r) => r.score === last.score).length,
    },
    rows,
  };
}

/** Stable JSON text. The code builds each object with a fixed key order. */
export function serializeRanking(r: Ranking): string {
  return JSON.stringify(r, null, 2) + "\n";
}

/** "1 skill", "2 skills". */
const count = (n: number, noun = "skill"): string => `${n} ${noun}${n === 1 ? "" : "s"}`;
const verb = (n: number, one: string, many: string): string => (n === 1 ? one : many);

export function formatRanking(r: Ranking): string {
  const out: string[] = [`Skill ranking ${r.rankingSchemaVersion}. Snapshot ${r.snapshot.snapshotId}${r.snapshot.hasUnverifiedPatch ? " (UNVERIFIED PATCH)" : ""}.`];
  for (const n of r.notApplied) out.push(`Note: ${n}`);
  for (const b of r.blocking) out.push(`BLOCKING: ${b}`);

  out.push("", "Preferences:");
  if (r.preferences.length === 0) out.push("  none");
  for (const w of r.preferences) out.push(w.used ? `  ${w.requestedName} (${w.level}, ${w.points}): used, ${w.evidence === "tag" ? `tag ${w.tagIds.join(", ")}` : TEXT_MATCH_LABEL}` : `  ${w.requestedName} (${w.level}, ${w.points}): not used. ${w.reason}`);
  if (!r.preferences.some((w) => w.used)) out.push("  THE LIST CANNOT USE A PREFERENCE. Each score is 0 and the order is by name only.");

  out.push("", "Exclusions:");
  if (r.exclusions.length === 0) out.push("  none");
  for (const x of r.exclusions) out.push(x.evidence === "text" ? `  ${x.requestedName}: removed ${count(x.removed)} by skill text (no tag exists): ${x.removedNames.map((n) => `${n.name} (${n.count})`).join(", ") || "none"}. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "stays", "stay")} with a quality text warning.` : x.applied ? `  ${x.requestedName}: removed ${count(x.removed)} (tag ${x.tagIds.join(", ")})${x.removedNames.length === 0 ? "" : `, with these added from skill text: ${x.removedNames.map((n) => `${n.name} (${n.count})`).join(", ")}`}. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "stays", "stay")} with a warning.` : `  ${x.requestedName}: NOT APPLIED. ${x.reason} Skills with this mechanic can be in the list. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "has", "have")} a text mention warning.`);
  out.push(`  Total: ${r.counts.removedByExclusions} removed, ${r.counts.keptWithExclusionWarning} kept with a warning.`);

  out.push("", "Hard requirements:");
  if (r.requirements.length === 0) out.push("  none");
  for (const q of r.requirements) out.push(q.applied ? `  ${q.requestedName}: dropped ${count(q.dropped)} with no ${q.tagIds.join(", ")} tag and no add decision. ${q.droppedWithTextMention} of them had a text mention only.` : `  ${q.requestedName}: NOT APPLIED. ${q.reason} The list does not check this requirement.`);

  out.push("", "Weapon:");
  const v = r.weapon;
  out.push(v.applied ? `  ${v.weaponTypeId}: ${v.usable} usable, ${v.notUsable} not usable, ${v.unknown} unknown. The list drops only the not usable skills. Use --json to see the source of each answer.` : `  NOT APPLIED. ${v.reason}`);

  // A row shows only what the sources state. --json holds the "not stated" and "inferred" text.
  const needsText = (needs: string[]): string => {
    const stated = needs.filter((n) => !n.startsWith("weapon: not stated"));
    return stated.length === 0 ? "" : ` | needs: ${stated.join(" · ")}`;
  };
  const row = (x: RankRow, head: string): void => {
    const same = r.rows.filter((o) => o.name === x.name).length > 1;
    const matches = x.matches.length === 0 ? "no match" : x.matches.map((m) => `${m.preference} +${m.points}${m.evidence === "tag" ? "" : ` [${EVIDENCE_LABEL[m.evidence]}]`}`).join(", ");
    out.push(`${head} ${x.name}${same ? ` [${x.id}]` : ""} (${x.kind})${x.score === null ? "" : ` score ${x.score}: ${matches}`} ${needsText(x.needs)}`);
    for (const w of x.warnings) out.push(`      ${w}`);
  };
  out.push("", "A row with no weapon: the data states no weapon. The skill can still have a requirement.");
  if (r.counts.developerSkills > 0) out.push(`${r.counts.developerSkills} developer ${r.counts.developerSkills === 1 ? "entry" : "entries"} (${DEVELOPER_PREFIX}) ${verb(r.counts.developerSkills, "is", "are")} not in the list.`);
  if (r.locked !== null) row(r.locked, "LOCKED (your main skill, no score):");
  if (r.lockedProblem !== null) out.push(`BLOCKING: ${r.lockedProblem}`);
  out.push(`Top ${r.counts.shown} of ${count(r.counts.ranked, "ranked skill")}:`);
  r.rows.forEach((x, i) => row(x, `${String(i + 1).padStart(3)}.`));
  if (r.rows.length > 0) out.push(`${count(r.counts.sameScoreNotShown, "more skill")} ${verb(r.counts.sameScoreNotShown, "has", "have")} the same score as the last one shown (${r.rows[r.rows.length - 1]!.score}). Use --top N to show more.`);
  return out.join("\n") + "\n";
}
