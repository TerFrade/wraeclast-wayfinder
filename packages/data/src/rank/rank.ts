// Skill ranking (phase 2D, D-048). It ranks the skill objects (active and spirit). It does not rank supports.
// It reads the player input only from the build input blueprint (phase 2E, D-055). The match rules are in blueprint/rules.ts.
// For a keyword with a mechanic tag, a text-only mention with no tag decision gives no score and cannot remove a skill.
// An ailment preference matches the skills that can cause it or use it. Each other keyword with no mechanic tag can match by skill text. A modifier matches by a stat of the skill, with the game text as the reason.
// Order of the steps: the locked main skill leaves the pool, then exclusions, then hard requirements, then the weapon filter, then scores.
// The output is a pure function of the blueprint, the object set and the options. It has no timestamp.

import { isBuildTagId } from "../build-tags/definitions.js";
import type { BuildMatchSource } from "../build-tags/facts.js";
import type { Blueprint, RuleEntry } from "../blueprint/blueprint.js";
import { makeFilters, type GameData } from "../blueprint/filters.js";
import { buildMatchSource, byText, DEVELOPER_PREFIX, hasAnswers, type Evidence, type Target } from "../blueprint/rules.js";
import type { WeightLevel } from "../intent/schema.js";
import { compareNames, compareSkills } from "../name-order.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { EffectLine } from "../objects/skill-effects.js";
import { skillNeeds, weaponName, type AscendancyLinks, type ItemSources } from "./needs.js";
import { WEAPON_SOURCE_LABEL, type WeaponAnswer, type WeaponSource, type WeaponState } from "./weapons.js";

export { LEVEL_POINTS, mechanicTagIds, type Evidence } from "../blueprint/rules.js";

/** Version of the ranking output. Change it when a field or a rule changes, and add a record to RANKING_VERSION_HISTORY (version-history.ts). */
export const RANKING_SCHEMA_VERSION = "4.1c.5";
export const DEFAULT_TOP = 15;
export const TEXT_MATCH_LABEL = "text match (no tag exists), weaker evidence";
export const EVIDENCE_LABEL: Readonly<Record<Exclude<Evidence, "tag">, string>> = {
  text: TEXT_MATCH_LABEL, added: "added from skill text", uses: "uses it (from skill text)", effect: "the skill gives or changes it", causes: "can cause it", build: "from the game data or the skill text",
};

/** The words for the source of a build tag match. */
export const BUILD_SOURCE_LABEL: Readonly<Record<BuildMatchSource, string>> = { data: "from a value in the game data", text: "from the skill text *" };

/** The game text of one effect line with its line breaks, the gem levels that have it, and a note when the line gives no points. */
export const effectText = ({ texts, helps }: EffectLine): string =>
  `${texts.map(({ text, levels }) => `“${text}”${levels.length === 0 ? "" : ` (gem level${levels.length === 1 ? "" : "s"} ${levels.join(" and ")})`}`).join(", ")}${helps ? "" : " (gives no points)"}`;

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
  /** "tag": removes by tag. "build": removes by build tag. "text": the keyword has no mechanic tag, so it removes by skill text. null when not applied. */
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
  /** The reason of an "effect" match: each game text of the skill for this modifier, also a text that gives no points. Absent for the others. */
  lines?: readonly EffectLine[];
  /** The source of a "build" match. Absent for the others. */
  source?: BuildMatchSource;
}

export interface RankWeapon {
  /** The required weapon type. null when the Build Intent requires none. */
  weaponTypeId: string | null;
  offHand: Blueprint["offHand"];
  equipmentPair: Blueprint["equipmentPair"];
  applied: boolean;
  reason: string | null;
  /** Counts of the skills that are left after the exclusions and the hard requirements. */
  usable: number;
  notUsable: number;
  unknown: number;
  /** The not usable skills that the list hides, grouped by the source of the answer, sorted by label. */
  hidden: { source: string; removed: number; removedNames: { name: string; count: number }[] }[];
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
  snapshot: Blueprint["snapshot"];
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

/** The source of a not usable answer. A pair rule also names the needed weapon and the label of the rule. */
function hiddenSource(answer: WeaponAnswer): string {
  const label = WEAPON_SOURCE_LABEL[answer.source!];
  return answer.pair === undefined ? label : `${label}, needs a ${weaponName(answer.pair.granting)}, ${answer.pair.rule.source}`;
}

/** The second weapon that a pair rule asks for. No text for a pair that is not allowed. */
function pairNeed(answer: WeaponAnswer | null | undefined): string[] {
  const pair = answer?.pair;
  if (pair === undefined || pair.rule.state === "not-allowed") return [];
  const passive = pair.rule.passive === undefined ? "" : ` with the passive ${pair.rule.passive}`;
  return [`also needs a ${weaponName(pair.granting)}${passive} (${pair.rule.source})`];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function rankSkills(blueprint: Blueprint, objects: ObjectSet, options: GameData & { top?: number; ascendancyLinks?: AscendancyLinks; itemSources?: ItemSources }): Ranking {
  const top = options.top ?? DEFAULT_TOP;
  if (!Number.isInteger(top) || top < 1) throw new Error("top must be a whole number of 1 or more.");

  const filters = makeFilters(objects, options);
  const { hasTag, decision, textOnly, textEvidence, matchOf, effectLines, buildTagFact, excluded, warned, meets, listed } = filters;

  const main = blueprint.mainSkill;
  const lockedSkill = filters.lockedSkill(main);
  const lockedProblem = main.mode === "must_use" && lockedSkill === undefined ? `The list did not lock the main skill "${main.requestedName}": ${main.mapReason ?? `the status is ${main.status}.`} The list does not replace it.` : null;

  const excl = blueprint.exclusions.items.map((r: RuleEntry) => ({ name: r.requestedName!, t: r.target }));
  const reqs = blueprint.hardRequirements.items.map((r: RuleEntry) => ({ name: r.requestedName!, t: r.target }));

  const unsureNote = (s: SkillObject, t: Target, name: string): string[] => (decision(s, t) === "unsure" ? [`unsure: ${name}`] : []);

  const pool = listed.filter((s) => s !== lockedSkill);
  const afterExclusions = pool.filter((s) => !excl.some((x) => excluded(s, x.t)));
  const afterRequirements = afterExclusions.filter((s) => reqs.every((r) => meets(s, r.t)));
  const dropped = afterExclusions.filter((s) => !afterRequirements.includes(s));

  const hardWeapon = blueprint.weapon;
  const weaponId = filters.requiredWeapon(hardWeapon);
  const offHand = blueprint.offHand;
  const offHandId = offHand === null ? null : filters.requiredWeapon(offHand);
  const equipmentPair = blueprint.equipmentPair;
  const answerOf = (s: SkillObject) => filters.answerOf(s, weaponId, offHandId, equipmentPair);
  const needsData = { ...filters.weaponData, links: options.ascendancyLinks ?? new Map(), sources: options.itemSources ?? new Map() };
  const states = new Map(afterRequirements.map((s) => [s, answerOf(s)]));
  const ranked = afterRequirements.filter((s) => filters.weaponKeeps(states.get(s) ?? null));
  const stateCount = (w: WeaponState): number => [...states.values()].filter((x) => x?.state === w).length;
  const namesOf = (list: SkillObject[]): { name: string; count: number }[] => [...new Set(list.map((s) => s.displayName))].sort(compareNames).map((name) => ({ name, count: list.filter((s) => s.displayName === name).length }));
  const hidden = afterRequirements.filter((s) => !filters.weaponKeeps(states.get(s) ?? null));
  const weapon: RankWeapon = {
    weaponTypeId: weaponId,
    offHand,
    equipmentPair,
    applied: weaponId !== null,
    reason:
      weaponId !== null ? null
      : hardWeapon.mode === "must_use" ? `The weapon "${hardWeapon.requestedName}" is ${hardWeapon.status}.`
      : hardWeapon.mode === "must_not_use" ? `The list does not apply the excluded weapon "${hardWeapon.requestedName}".`
      : "The Build Intent requires no weapon.",
    usable: stateCount("usable"),
    notUsable: stateCount("not-usable"),
    unknown: stateCount("unknown"),
    hidden: [...new Set(hidden.map((s) => hiddenSource(states.get(s)!)))].sort(cmp).map((source) => {
      const group = hidden.filter((s) => hiddenSource(states.get(s)!) === source);
      return { source, removed: group.length, removedNames: namesOf(group) };
    }),
  };

  const preferences = blueprint.preferences.items.map((p) => {
    const t: Target = { keywordId: p.keywordId, tagIds: p.tagIds, ...(p.rule === "modifier" && p.resolvedId !== null ? { modifierId: p.resolvedId } : {}), ...(isBuildTagId(p.resolvedId) ? { buildTagId: p.resolvedId } : {}), reason: null };
    const used = p.match !== null;
    return { requestedName: p.requestedName!, level: p.level, points: p.points, used, evidence: p.match, keywordId: p.keywordId, tagIds: p.tagIds, reason: p.matchReason, t };
  });

  const textWarnings = (s: SkillObject): string[] => [
    ...excl.filter((x) => warned(s, x.t)).map((x) => (x.t.buildTagId !== undefined ? `WARNING: the data does not show for certain if the skill has excluded "${x.name}". The list keeps it. Check it.` : decision(s, x.t) === "uses" ? `WARNING: the skill uses excluded "${x.name}" (from skill text). The list keeps it. Check it.` : `WARNING: ${byText(x.t) ? "only the quality text" : "the text"} mentions excluded "${x.name}". The skill has no tag for it. Check it.`)),
    ...new Set([...excl.filter((x) => x.t.buildTagId === undefined).flatMap((x) => unsureNote(s, x.t, x.name)), ...preferences.filter((w) => w.used).flatMap((w) => unsureNote(s, w.t, w.requestedName))]),
    // A preference that has a keyword gets the mention note, also when no tag can score it.
    // A keyword that scores by text shows as a match, not as a warning. For an ailment, a reviewed fact is better than the text, so no note shows.
    ...[...new Set(preferences.filter((w) => decision(s, w.t) === null && textEvidence(s, w.t) && !preferences.some((o) => (o.evidence === "text" || o.evidence === "causes") && o.keywordId === w.keywordId)).map((w) => `text mention, not proof: ${w.requestedName}`))],
  ];

  const scored = ranked.map((s): RankRow => {
    const hits = preferences.flatMap((w) => {
      const evidence = matchOf(s, w.evidence, w.t);
      return evidence === null ? [] : [{ preference: w.requestedName, points: w.points, evidence, ...(evidence === "effect" ? { lines: effectLines(s, w.t) } : {}), ...(evidence === "build" ? { source: buildMatchSource(buildTagFact(s, w.t)!) } : {}) }];
    });
    return { id: s.id, name: s.displayName, kind: s.kind, score: hits.reduce((n, m) => n + m.points, 0), matches: hits, weapon: states.get(s)?.state ?? null, weaponSource: states.get(s)?.source ?? null, needs: [...pairNeed(states.get(s)), ...skillNeeds(s, needsData)], warnings: textWarnings(s) };
  });
  scored.sort((a, b) => b.score! - a.score! || compareSkills(a, b));
  const rows = scored.slice(0, top);
  const last = rows[rows.length - 1];

  let locked: RankRow | null = null;
  if (lockedSkill !== undefined) {
    const answer = filters.lockedAnswerOf(lockedSkill, weaponId, offHandId, equipmentPair);
    const lockedWeapon = answer?.state ?? null;
    const warnings = [
      ...(lockedWeapon === "not-usable" ? [`CONFLICT: the skill is not usable with ${equipmentPair === null ? `the weapon type "${weaponId}"` : "the selected equipment"} (source: ${WEAPON_SOURCE_LABEL[answer!.source!]}${answer!.pair === undefined ? "" : `, ${answer!.pair.rule.source}`}). The list keeps your main skill.${equipmentPair === null ? " Change one of the two." : ""}`] : []),
      ...excl.filter((x) => excluded(lockedSkill, x.t)).map((x) => `CONFLICT: the skill ${byText(x.t) ? "text names" : x.t.buildTagId !== undefined ? "has" : hasTag(lockedSkill, x.t) ? "has the tag of" : "has, from its text,"} excluded "${x.name}". The list keeps your main skill. Change one of the two.`),
      ...reqs.filter((r) => !meets(lockedSkill, r.t)).map((r) => `WARNING: the skill does not have ${r.t.buildTagId === undefined ? "the tag of " : decision(lockedSkill, r.t) === "unsure" ? "for certain the " : "the "}required "${r.name}". The list keeps your main skill. Change one of the two.`),
      ...textWarnings(lockedSkill),
    ];
    locked = { id: lockedSkill.id, name: lockedSkill.displayName, kind: lockedSkill.kind, score: null, matches: [], weapon: lockedWeapon, weaponSource: answer?.source ?? null, needs: [...pairNeed(answer), ...skillNeeds(lockedSkill, needsData)], warnings };
  }

  const notApplied = [
    "The list does not filter by class or ascendancy.",
    ...(weapon.applied ? [] : ["The list does not filter by weapon. A listed skill can need a weapon that you do not use."]),
    "The list does not apply the Unarmed state, the manual combat action limit, the playstyle or the inspiration skills.",
  ];

  return {
    rankingSchemaVersion: RANKING_SCHEMA_VERSION,
    snapshot: blueprint.snapshot,
    notApplied,
    blocking: blueprint.blocking,
    locked,
    lockedProblem,
    preferences: preferences.map(({ t: _t, ...w }) => ({ ...w, tagIds: w.evidence === "tag" ? w.tagIds : [] })),
    exclusions: excl.map((x): RankExclusion => {
      const removed = pool.filter((s) => excluded(s, x.t));
      const evidence: Evidence | null = x.t.buildTagId !== undefined ? "build" : x.t.tagIds.length > 0 ? "tag" : byText(x.t) ? "text" : null;
      return {
        requestedName: x.name,
        applied: evidence !== null,
        keywordId: x.t.keywordId,
        tagIds: x.t.tagIds,
        evidence,
        removed: removed.length,
        removedNames: namesOf(removed.filter((s) => (x.t.buildTagId === undefined ? !hasTag(s, x.t) : buildMatchSource(buildTagFact(s, x.t)!) === "text"))),
        keptWithWarning: ranked.filter((s) => warned(s, x.t)).length,
        reason: evidence === null ? x.t.reason : null,
      };
    }),
    requirements: reqs.map((r) => {
      const out = afterExclusions.filter((s) => !meets(s, r.t));
      return { requestedName: r.name, applied: hasAnswers(r.t), keywordId: r.t.keywordId, tagIds: r.t.tagIds, dropped: out.length, droppedWithTextMention: out.filter((s) => textOnly(s, r.t) && decision(s, r.t) !== "no").length, reason: r.t.reason };
    }),
    weapon,
    counts: {
      skills: objects.skills.length,
      developerSkills: objects.skills.length - listed.length,
      removedByExclusions: pool.length - afterExclusions.length,
      keptWithExclusionWarning: ranked.filter((s) => excl.some((x) => warned(s, x.t))).length,
      droppedByRequirements: dropped.length,
      droppedByRequirementsWithTextMention: dropped.filter((s) => reqs.some((r) => !meets(s, r.t) && textOnly(s, r.t) && decision(s, r.t) !== "no")).length,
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
  for (const w of r.preferences) out.push(w.used ? `  ${w.requestedName} (${w.level}, ${w.points}): applied, ${w.evidence === "tag" ? `tag ${w.tagIds.join(", ")}` : w.evidence === "effect" ? "skills that give or change it" : w.evidence === "causes" ? "skills that can cause it or use it" : w.evidence === "build" ? "build tag" : TEXT_MATCH_LABEL}` : `  ${w.requestedName} (${w.level}, ${w.points}): not applied. ${w.reason}`);
  if (!r.preferences.some((w) => w.used)) out.push("  THE LIST CANNOT APPLY A PREFERENCE. Each score is 0 and the order is by name only.");

  out.push("", "Exclusions:");
  if (r.exclusions.length === 0) out.push("  none");
  for (const x of r.exclusions) out.push(x.evidence === "text" ? `  ${x.requestedName}: removed ${count(x.removed)} by skill text (no tag exists): ${x.removedNames.map((n) => `${n.name} (${n.count})`).join(", ") || "none"}. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "stays", "stay")} with a quality text warning.` : x.applied ? `  ${x.requestedName}: removed ${count(x.removed)} (${x.evidence === "build" ? "build tag" : `tag ${x.tagIds.join(", ")}`})${x.removedNames.length === 0 ? "" : `, with these ${x.evidence === "build" ? "" : "added "}from skill text: ${x.removedNames.map((n) => `${n.name} (${n.count})`).join(", ")}`}. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "stays", "stay")} with a warning.` : `  ${x.requestedName}: NOT APPLIED. ${x.reason} Skills with this mechanic can be in the list. ${count(x.keptWithWarning, "ranked skill")} ${verb(x.keptWithWarning, "has", "have")} a text mention warning.`);
  out.push(`  Total: ${r.counts.removedByExclusions} removed, ${r.counts.keptWithExclusionWarning} kept with a warning.`);

  out.push("", "Hard requirements:");
  if (r.requirements.length === 0) out.push("  none");
  for (const q of r.requirements) out.push(q.applied ? `  ${q.requestedName}: dropped ${count(q.dropped)} ${q.tagIds.length === 0 ? "without this build tag." : `with no ${q.tagIds.join(", ")} tag and no add decision. ${q.droppedWithTextMention} of them had a text mention only.`}` : `  ${q.requestedName}: NOT APPLIED. ${q.reason} The list does not check this requirement.`);

  out.push("", "Weapon:");
  const v = r.weapon;
  out.push(v.applied ? `  ${v.weaponTypeId}: ${v.usable} usable, ${v.notUsable} not usable, ${v.unknown} unknown. The list drops only the not usable skills. --json shows the source of each listed answer.` : `  NOT APPLIED. ${v.reason}`);
  if (v.offHand?.requestedName != null) {
    const pair = v.equipmentPair;
    const label = pair?.state === "warning" ? "WARNING" : pair?.state === "allowed" ? "applied" : "not applied";
    const detail = pair?.message ?? v.offHand.reason;
    const source = pair?.source == null ? "" : ` (${pair.source})`;
    out.push(`  Off-hand "${v.offHand.requestedName}": ${label}${source}.${detail === null ? "" : ` ${detail}`}`);
  }
  for (const h of v.hidden) out.push(`    Hidden, ${count(h.removed)} (${h.source}): ${h.removedNames.map((n) => `${n.name} (${n.count})`).join(", ")}.`);

  // A row shows only what the sources state. --json holds the "not stated" and "inferred" text.
  const needsText = (needs: string[]): string => {
    const stated = needs.filter((n) => !n.startsWith("weapon: not stated"));
    return stated.length === 0 ? "" : ` | needs: ${stated.join(" · ")}`;
  };
  const row = (x: RankRow, head: string): void => {
    const same = r.rows.filter((o) => o.name === x.name).length > 1;
    const matches = x.matches.length === 0 ? "no match" : x.matches.map((m) => `${m.preference} +${m.points}${m.evidence === "tag" ? "" : ` [${m.source === undefined ? EVIDENCE_LABEL[m.evidence] : BUILD_SOURCE_LABEL[m.source]}]`}`).join(", ");
    out.push(`${head} ${x.name}${same ? ` [${x.id}]` : ""} (${x.kind})${x.score === null ? "" : ` score ${x.score}: ${matches}`} ${x.weapon === "unknown" ? "| weapon: unknown" : ""}${needsText(x.needs)}`);
    for (const m of x.matches) for (const line of m.lines ?? []) out.push(`      ${m.preference}: ${effectText(line).replaceAll("\n", "\n          ")}`);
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
