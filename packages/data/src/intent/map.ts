// The Build Intent mapper (phase 2B). It resolves each requested name to a 2A object ID.
// Rules, in this order: exact name, case-insensitive unique match, tag display names (keywords only), the 2A link-mark rules (keywords only), the synonym table.
// The keyword index holds only keywords of class mechanic (D-041).
// A rule that fits no object, or more than one object, does not apply. The mapper never guesses.
// The names of the build tags (D-126, build-tags/definitions.ts) come after the link-mark rules and before the synonym table, for mechanic words only.
// Phase 2C adds a last rule for mechanic words: modifier (lookupModifier on the modifier objects). It runs only when the caller gives a modifier set, and only after every rule above.
// The mapper never changes a mode. A hard requirement stays a hard requirement, also when its name does not resolve.
// The output is a pure function of the Build Intent, the object set and the synonym table. It has no timestamp.

import { buildTagName, buildTagOfName, isBuildTagId } from "../build-tags/definitions.js";
import { makeMarkResolver, type MarkResolver } from "../objects/marks.js";
import { lookupModifier } from "../objects/modifier-lookup.js";
import { DIRECTIONS, STAT_KINDS, type ModifierSet } from "../objects/modifier-schemas.js";
import type { ObjectSet } from "../objects/schemas.js";
import type { OfferedSkills } from "../preview/skill-visibility.js";
import { checkEquipmentPair, isOffHandItem, OFF_HAND_ITEM_IDS, type EquipmentPairCheck } from "../rank/weapon-pairs.js";
import { tagDisplayInfo } from "./tag-display.js";
import { weaponClassTable, type WeaponClass } from "./weapon-check.js";
import { ADDITIONAL_SKILLS_VERSION, INTENT_SCHEMA_VERSION, intentVersionHas, MAIN_SKILL_SOURCE_VERSION, type BuildIntent, type IntentMode, type SourceType, type WeightLevel } from "./schema.js";
import { KNOWN_UNRESOLVED, SYNONYMS, type EvidenceLevel, type Synonym, type SynonymTargetType } from "./synonyms.js";

export type NameRule = "exact" | "case-insensitive" | "weapon-family" | "tag-display" | "link-mark:plural-s" | "link-mark:alias" | "build-tag" | "synonym" | "modifier" | "snapshot-selection" | "skill-gem-default";
/** The type of a resolved object. "modifier" is a phase 2C modifier object. It is not a synonym target type. */
export type ResolvedType = SynonymTargetType | "modifier" | "offHandItem";
export const MODIFIER_HARD_NOTE = "The mapper records the modifier. Hard requirements and exclusions do not check modifiers against skills yet.";

/** What a resolved modifier word covers. Counts are of the unscoped stats (global and local). The word always equals the name core. */
export interface ModifierDetail {
  unscopedStats: number;
  scopedStats: number;
  /** The unscoped stats by kind and direction, with their counts. Only present pairs. In the order of the kinds, then increase before decrease. */
  unscopedKinds: { kind: (typeof STAT_KINDS)[number]; direction: (typeof DIRECTIONS)[number]; count: number }[];
  /** The core alias that the word used (D-046). Absent when the word is the core itself, so such an entry keeps its bytes. */
  alias?: { from: string; to: string; evidenceLevel: string; verifiedInGame: boolean; decision: string };
}
export type MapStatus = "resolved" | "unresolved" | "ambiguous" | "not-requested" | "not-checkable";
export type ReportStatus = MapStatus | "conflict";
export type ReportSection = "hard" | "preference" | "inspiration";
export type SourceCheck = "gem-found" | "gem-not-found" | "gem-ambiguous" | "not-checkable-yet" | "not-requested";

export interface Mapped {
  requestedName: string | null;
  status: MapStatus;
  resolvedId: string | null;
  resolvedName: string | null;
  rule: NameRule | null;
  /** The IDs that fit, when status is ambiguous. Sorted. */
  candidates: string[];
  reason: string | null;
  /** true when a family name (a keyword that more than one weapon type shares, such as Sword) gave the candidates. Absent otherwise. */
  familyMatch?: true;
  /** true when no skill menu offers the named skill, or when a main skill has a selected record that only the additional-skill menu offers. reason says why, in words for the player. Absent otherwise. */
  refused?: true;
  /** Set when the rule is modifier. Absent otherwise. */
  modifier?: ModifierDetail;
}

export interface ReportEntry {
  /** The path of the requested name in the Build Intent. */
  path: string;
  section: ReportSection;
  /** null for preferences and inspiration. */
  mode: IntentMode | null;
  requestedName: string;
  status: ReportStatus;
  rule: NameRule | null;
  resolvedType: ResolvedType | null;
  resolvedId: string | null;
  candidates: string[];
  reason: string | null;
  /** The synonym evidence, when the rule is synonym. */
  evidence: string | null;
  evidenceLevel: EvidenceLevel | null;
  /** true when a hard requirement is not resolved. The build cannot use it yet. */
  blocking: boolean;
  /** true when a family name gave the candidates. Absent otherwise. */
  familyMatch?: true;
  /** true when the resolved weapon type has the in-game state not-in-game (D-043). Absent otherwise. */
  notInGame?: true;
  /** A note on the entry, for example the in-game flag text. Absent otherwise. */
  note?: string;
  /** The resolved modifier name and what it covers. Absent unless the rule is modifier. */
  modifierName?: string;
  modifier?: ModifierDetail;
}

export interface MappedMechanicRule extends Mapped {
  mode: "must_use" | "must_not_use";
  scope: string[];
  semanticMatchRequired: boolean;
}

export type MappedOffHand = Mapped & {
  mode: "must_use" | "engine_select";
  weaponClass: WeaponClass | null;
};

export interface MappedIntent {
  schemaVersion: typeof INTENT_SCHEMA_VERSION;
  snapshot: {
    snapshotId: string;
    objectsSchemaVersion: string;
    patch: string;
    hasUnverifiedPatch: boolean;
    sources: { sourceId: string; commit: string }[];
    /** The modifier layer, when at least one entry used the rule modifier. Absent otherwise, so an intent in which each name resolves without that rule has the same bytes as in 2B. */
    modifiers?: { schemaVersion: string; nameRule: string; patch: string };
  };
  gamePatch: string | null;
  acquisitionMode: string;
  /** Hard requirements and hard constraints. */
  hard: {
    class: Mapped & { mode: IntentMode };
    ascendancy: Mapped & { mode: IntentMode };
    weapon: Mapped & { mode: IntentMode; weaponClass: WeaponClass | null };
    offHand?: MappedOffHand;
    equipmentPair: EquipmentPairCheck | null;
    /** Unarmed state (D-038). definition is the text of the keyword Unarmed. */
    unarmed: { mode: IntentMode; status: "resolved" | "unresolved"; keywordId: string | null; definition: string | null };
    mainSkill: Mapped & { mode: "must_use" | "engine_select"; sourceType: SourceType; sourceCheck: SourceCheck };
    requiredSkills: Mapped[];
    requiredMechanics: MappedMechanicRule[];
    excludedMechanics: MappedMechanicRule[];
    manualCombatActionLimit: number | null;
    /** Not given: the Build Intent does not have the field. */
    lockedPassives?: number[];
  };
  preferences: {
    mechanics: (Mapped & { weight: WeightLevel })[];
    playstyle: Omit<BuildIntent["playstyle"], "manualCombatActionLimit">;
    defences?: NonNullable<BuildIntent["defences"]>;
  };
  inspiration: { skills: Mapped[] };
  campaign: BuildIntent["campaign"];
  /** Stored as the player wrote it. The code never reads it. */
  playerDescription: string;
  report: ReportEntry[];
  /** Report lines that are not errors, for example the game patch check. */
  notes: string[];
  summary: {
    byStatus: Record<ReportStatus, number>;
    byRule: Record<string, number>;
    blocking: number;
    /** Hard requirements that the code cannot check yet (a main skill source other than a gem). They are not blocking. */
    hardNotCheckedYet: number;
    /** Hard (must_use) weapon requirements whose weapon type is not in the game (D-043). They are also blocking. */
    hardNotInGame: number;
  };
}

// ---- Name index ----

interface IndexEntry {
  id: string;
  display: string;
  names: (string | null)[];
}

interface NameIndex {
  type: SynonymTargetType;
  label: string;
  display: Map<string, string>;
  exact: Map<string, Set<string>>;
  lower: Map<string, Set<string>>;
  /** Lower-case tag display name to keyword IDs (keywords only). */
  tagDisplay: Map<string, Set<string>> | null;
  /** Lower-case name to the keywords that the index leaves out, with their class (keywords only). */
  leftOut: Map<string, string[]> | null;
  /** Lower-case family name (a keyword key that more than one weapon type shares) to the weapon type IDs (weapon types only). */
  family: Map<string, Set<string>> | null;
}

function add(m: Map<string, Set<string>>, key: string, id: string): void {
  const s = m.get(key) ?? new Set<string>();
  s.add(id);
  m.set(key, s);
}

function makeIndex(type: SynonymTargetType, label: string, entries: readonly IndexEntry[]): NameIndex {
  const idx: NameIndex = { type, label, display: new Map(), exact: new Map(), lower: new Map(), tagDisplay: null, leftOut: null, family: null };
  for (const e of entries) {
    idx.display.set(e.id, e.display);
    for (const n of e.names) {
      // An empty name never matches.
      if (n === null || n === "") continue;
      add(idx.exact, n, e.id);
      add(idx.lower, n.toLowerCase(), e.id);
    }
  }
  return idx;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type Outcome =
  | { status: "resolved"; id: string; rule: NameRule; synonym: Synonym | null; modifier?: { name: string; detail: ModifierDetail } }
  | { status: "ambiguous"; candidates: string[]; rule: NameRule; family?: true; reason?: string }
  | { status: "unresolved"; reason: string };

function modifierOutcome(modifiers: ModifierSet, word: string): Outcome | { status: "none"; text: string } {
  const r = lookupModifier(modifiers, word);
  if (r.status === "resolved") {
    const unscopedKinds: ModifierDetail["unscopedKinds"] = [];
    for (const k of STAT_KINDS) {
      for (const d of DIRECTIONS) {
        const n = r.unscopedStats.filter((x) => x.kind === k && x.direction === d).length;
        if (n > 0) unscopedKinds.push({ kind: k, direction: d, count: n });
      }
    }
    return {
      status: "resolved",
      id: r.modifier.id,
      rule: "modifier",
      synonym: null,
      modifier: { name: r.modifier.name, detail: { unscopedStats: r.unscopedStats.length, scopedStats: r.scopedCount, unscopedKinds, ...(r.alias !== null ? { alias: { from: r.alias.from, to: r.alias.to, evidenceLevel: r.alias.evidenceLevel, verifiedInGame: r.alias.verifiedInGame, decision: r.alias.decision } } : {}) } },
    };
  }
  return { status: "none", text: `Modifier lookup: ${r.reason}. ${r.detail}` };
}

function resolveName(idx: NameIndex, name: string, marks: MarkResolver | null, synonyms: readonly Synonym[], modifiers: ModifierSet | null): Outcome {
  const pick = (set: Set<string> | undefined, rule: NameRule): Outcome | null => {
    if (set === undefined || set.size === 0) return null;
    if (set.size === 1) return { status: "resolved", id: [...set][0]!, rule, synonym: null };
    return { status: "ambiguous", candidates: [...set].sort(cmp), rule };
  };
  const exact = pick(idx.exact.get(name), "exact");
  if (exact !== null) return exact;
  const ci = pick(idx.lower.get(name.toLowerCase()), "case-insensitive");
  if (ci !== null) return ci;

  if (idx.family !== null) {
    // A family name: the plain key or its plural, for example Sword or Swords.
    const l = name.toLowerCase();
    const set = idx.family.get(l) ?? idx.family.get(l.replace(/s$/, ""));
    if (set !== undefined) return { status: "ambiguous", candidates: [...set].sort(cmp), rule: "weapon-family", family: true };
  }

  if (idx.tagDisplay !== null) {
    const td = pick(idx.tagDisplay.get(name.toLowerCase()), "tag-display");
    if (td !== null) return td;
  }

  if (marks !== null) {
    // Only the plural and alias rules add to the name rules above. The exact and case rules ran already.
    const r = marks.resolve(name);
    if (r !== null && (r.rule === "plural-s" || r.rule === "alias") && idx.display.has(r.key)) {
      return { status: "resolved", id: r.key, rule: `link-mark:${r.rule}`, synonym: null };
    }
  }

  const buildTag = idx.type === "keyword" ? buildTagOfName(name) : undefined;
  if (buildTag !== undefined) return { status: "resolved", id: buildTag.id, rule: "build-tag", synonym: null };

  const hits = synonyms.filter((s) => s.from.toLowerCase() === name.toLowerCase());
  if (hits.length > 0) {
    const ofType = hits.filter((s) => s.toType === idx.type || (idx.type === "keyword" && s.toType === "buildTag"));
    if (ofType.length === 0) {
      return { status: "unresolved", reason: `A synonym names this word, but its target type is ${hits.map((s) => s.toType).join(", ")}. This field needs type ${idx.type}. The mapper does not use it.` };
    }
    const targets = [...new Set(ofType.map((s) => s.toId))].sort(cmp);
    if (targets.length > 1) return { status: "ambiguous", candidates: targets, rule: "synonym" };
    if (!idx.display.has(targets[0]!) && !isBuildTagId(targets[0]!)) {
      return { status: "unresolved", reason: `A synonym names the ID "${targets[0]}", which is not a ${idx.label} object.` };
    }
    return { status: "resolved", id: targets[0]!, rule: "synonym", synonym: ofType[0]! };
  }
  const left = idx.leftOut?.get(name.toLowerCase());
  if (left !== undefined) {
    return { status: "unresolved", reason: `Not a mechanic: the name fits ${left.join(", ")}, which the data does not class as a mechanic. The mapper does not use it.` };
  }
  // Phase 2C: the modifier rule is the last rule. It runs for mechanic words only, and only when the caller gave a modifier set.
  let modifierText = "";
  if (modifiers !== null && idx.type === "keyword") {
    const m = modifierOutcome(modifiers, name);
    if (m.status !== "none") return m;
    modifierText = ` ${m.text}`;
  }
  const gap = idx.type === "keyword" && modifiers === null ? KNOWN_UNRESOLVED.find((g) => g.from.toLowerCase() === name.toLowerCase()) : undefined;
  if (gap !== undefined) return { status: "unresolved", reason: `${gap.reason} No mechanic keyword fits this name.` };
  const tried = ["exact name", "case-insensitive match", ...(idx.tagDisplay !== null ? ["tag display name"] : []), ...(marks !== null ? ["link-mark rules"] : []), ...(idx.type === "keyword" ? ["build tag names"] : []), "synonym table", ...(modifiers !== null && idx.type === "keyword" ? ["modifier lookup"] : [])].join(", ");
  return { status: "unresolved", reason: `No ${idx.label} object fits this name. Rules tried: ${tried}.${modifierText}` };
}

// ---- Mapping ----

/**
 * The record that a plain skill name means, from all records with that name: the only record, or the only gem that the
 * player can cut (crafting level above 0). null when the player must select a source. The mapper and the menu use it.
 */
export function plainNameSkill<T extends { craftingLevel: number }>(records: readonly T[]): T | null {
  const gems = records.filter((x) => x.craftingLevel > 0);
  return (records.length === 1 ? records[0] : gems.length === 1 ? gems[0] : null) ?? null;
}

const OFF_HAND_NAMES: Record<(typeof OFF_HAND_ITEM_IDS)[number], { display: string; plural: string }> = {
  Shield: { display: "Shield", plural: "Shields" },
  Buckler: { display: "Buckler", plural: "Bucklers" },
  Focus: { display: "Focus", plural: "Foci" },
  Quiver: { display: "Quiver", plural: "Quivers" },
  TowerShield: { display: "Tower Shield", plural: "Tower Shields" },
  CrestShield: { display: "Crest Shield", plural: "Crest Shields" },
  Targe: { display: "Targe", plural: "Targes" },
};

export function snapshotIdOf(objects: Pick<ObjectSet, "patch" | "sources">): string {
  return [objects.patch, ...objects.sources.map((s) => `${s.sourceId}@${s.commit}`)].join("|");
}

export function mapIntent(intent: BuildIntent, objects: ObjectSet, synonyms: readonly Synonym[] = SYNONYMS, modifiers: ModifierSet | null = null, options?: Partial<OfferedSkills>): MappedIntent {
  const classIdx = makeIndex("class", "class", objects.classes.map((x) => ({ id: x.id, display: x.name, names: [x.name] })));
  const ascIdx = makeIndex("ascendancy", "ascendancy", objects.ascendancies.map((x) => ({ id: x.id, display: x.name, names: [x.name] })));
  // A weapon type has a display name (often a plural) and a key such as "Bow". Both are names.
  const weaponNames = objects.weaponTypes.map((x) => ({ id: x.id, display: x.name ?? x.id, names: [x.name, x.id] }));
  const weaponIdx = makeIndex("weaponType", "weapon type", weaponNames);
  const familyIds = new Map<string, Set<string>>();
  for (const w of objects.weaponTypes) if (w.keywordId !== null) add(familyIds, w.keywordId.toLowerCase(), w.id);
  weaponIdx.family = new Map([...familyIds].filter(([, ids]) => ids.size > 1));
  const offHandIdx = makeIndex("weaponType", "off-hand item", [
    ...weaponNames.filter((item) => item.id !== "Unarmed" && !isOffHandItem(item.id)),
    ...OFF_HAND_ITEM_IDS.map((id) => {
      const { display, plural } = OFF_HAND_NAMES[id];
      return { id, display, names: [id, display, plural] };
    }),
  ]);
  offHandIdx.family = weaponIdx.family;
  const skillIndex = (skills: ObjectSet["skills"]): NameIndex => makeIndex("skill", "gem skill", skills.map((x) => ({ id: x.id, display: x.displayName, names: [x.displayName] })));
  const refusal = options?.refusal ?? (() => null);
  const skillIdx = skillIndex(objects.skills.filter((x) => refusal(x) === null));
  const refusedIdx = skillIndex(objects.skills.filter((x) => refusal(x) !== null));
  const mainSkillIdx = options?.mainSkillIds === undefined ? skillIdx : skillIndex(objects.skills.filter((x) => options.mainSkillIds!.has(x.id)));
  // The keyword index holds only keywords of class mechanic (D-041). The other keywords are named in the reason when a name fits only them.
  const keywordIdx = makeIndex("keyword", "mechanic keyword", objects.keywords.filter((x) => x.class === "mechanic").map((x) => ({ id: x.id, display: x.term === "" ? x.id : x.term, names: [x.id, x.term] })));
  const leftOut = new Map<string, string[]>();
  for (const x of objects.keywords) {
    if (x.class === "mechanic") continue;
    for (const n of new Set([x.id, x.term])) {
      if (n === "") continue;
      const l = n.toLowerCase();
      leftOut.set(l, [...(leftOut.get(l) ?? []), `${x.id} (class ${x.class})`]);
    }
  }
  for (const [k, v] of leftOut) leftOut.set(k, [...new Set(v)].sort(cmp));
  keywordIdx.leftOut = leftOut;
  keywordIdx.tagDisplay = tagDisplayInfo(objects, keywordIdx.lower).names;
  const marks = makeMarkResolver(objects.keywords.map((k) => k.id), []);

  const report: ReportEntry[] = [];
  const notes: string[] = [];

  const run = (idx: NameIndex, section: ReportSection, mode: IntentMode | null, path: string, name: string, useMarks: boolean, gemDefault = false): Mapped => {
    let o = resolveName(idx, name, useMarks ? marks : null, synonyms, modifiers);
    if (gemDefault && o.status === "ambiguous") {
      const ids = new Set(o.candidates);
      const gem = plainNameSkill(objects.skills.filter((x) => ids.has(x.id)));
      if (gem !== null) o = { status: "resolved", id: gem.id, rule: "skill-gem-default", synonym: null };
    }
    const hard = section === "hard";
    const base = { path, section, mode, requestedName: name, evidence: null, evidenceLevel: null } as const;
    if (o.status === "resolved") {
      const syn = o.synonym;
      const mod = o.modifier;
      // A modifier word in a hard slot resolves, but nothing checks it against skills yet. The entry says so.
      if (mod !== undefined && hard) notes.push(`Modifier in a hard slot at ${path}: "${name}" resolves to ${o.id}. The mode stays ${mode}. ${MODIFIER_HARD_NOTE}`);
      report.push({
        ...base,
        status: "resolved",
        rule: o.rule,
        resolvedType: mod !== undefined ? "modifier" : isBuildTagId(o.id) ? "buildTag" : idx === offHandIdx && isOffHandItem(o.id) ? "offHandItem" : idx.type,
        resolvedId: o.id,
        candidates: [],
        reason: null,
        evidence: syn?.evidence ?? null,
        evidenceLevel: syn?.evidenceLevel ?? null,
        blocking: false,
        ...(mod !== undefined ? { modifierName: mod.name, modifier: mod.detail } : {}),
        ...(mod !== undefined && hard ? { note: MODIFIER_HARD_NOTE } : {}),
      });
      return {
        requestedName: name,
        status: "resolved",
        resolvedId: o.id,
        resolvedName: mod !== undefined ? mod.name : isBuildTagId(o.id) ? buildTagName(o.id) : idx.display.get(o.id)!,
        rule: o.rule,
        candidates: [],
        reason: null,
        ...(mod !== undefined ? { modifier: mod.detail } : {}),
      };
    }
    if (o.status === "ambiguous") {
      let reason = o.reason ?? `${o.candidates.length} ${idx.label} objects fit this name (rule ${o.rule}). The mapper does not pick one.`;
      if (o.family === true) {
        const flags = o.candidates.map((c) => `${c} ${objects.weaponTypes.find((w) => w.id === c)?.inGame.state ?? "unknown"}`).join(", ");
        reason += ` Family name: all references in the game data use the family, not the hand (keywords Sword, Axe, Mace; item class marks [Sword|One Hand Sword]). In-game flags: ${flags}.`;
      }
      const fam = o.family === true ? ({ familyMatch: true } as const) : {};
      report.push({ ...base, ...fam, status: "ambiguous", rule: o.rule, resolvedType: null, resolvedId: null, candidates: o.candidates, reason, blocking: hard });
      return { requestedName: name, status: "ambiguous", resolvedId: null, resolvedName: null, rule: null, candidates: o.candidates, reason, ...fam };
    }
    report.push({ ...base, status: "unresolved", rule: null, resolvedType: null, resolvedId: null, candidates: [], reason: o.reason, blocking: hard });
    return { requestedName: name, status: "unresolved", resolvedId: null, resolvedName: null, rule: null, candidates: [], reason: o.reason };
  };

  const notRequested: Mapped = { requestedName: null, status: "not-requested", resolvedId: null, resolvedName: null, rule: null, candidates: [], reason: null };

  const choice = <Mode extends IntentMode>(idx: NameIndex, path: string, c: { mode: Mode; requestedName: string | null }): Mapped & { mode: Mode } =>
    c.requestedName === null ? { ...notRequested, mode: c.mode } : { ...run(idx, "hard", c.mode, `${path}.requestedName`, c.requestedName, false), mode: c.mode };

  const cls = choice(classIdx, "character.class", intent.character.class);
  const asc = choice(ascIdx, "character.ascendancy", intent.character.ascendancy);
  const weaponBase = choice(weaponIdx, "weapon", intent.weapon);
  const classes = weaponClassTable(objects);
  const classOf = (id: string | null): WeaponClass | null =>
    id === null || isOffHandItem(id) ? null : (classes.byId.get(id) ?? "unknown");
  const weapon = { ...weaponBase, weaponClass: classOf(weaponBase.resolvedId) };
  const offHandBase = intent.offHand === undefined ? undefined : choice(offHandIdx, "offHand", intent.offHand);
  const offHand = offHandBase === undefined ? undefined : { ...offHandBase, weaponClass: classOf(offHandBase.resolvedId) };
  const equipmentPair = weapon.mode === "must_use" && weapon.resolvedId !== null && offHand?.mode === "must_use" && offHand.resolvedId !== null
    ? checkEquipmentPair(weapon.resolvedId, offHand.resolvedId)
    : null;

  // An ascendancy that belongs to another class makes the two requirements impossible together.
  if (intent.character.class.mode === "must_use" && intent.character.ascendancy.mode === "must_use" && cls.resolvedId !== null && asc.resolvedId !== null) {
    const a = objects.ascendancies.find((x) => x.id === asc.resolvedId)!;
    if (a.classId !== cls.resolvedId) {
      report.push({
        path: "character.ascendancy",
        section: "hard",
        mode: "must_use",
        requestedName: intent.character.ascendancy.requestedName!,
        status: "conflict",
        rule: null,
        resolvedType: null,
        resolvedId: null,
        candidates: [],
        reason: `The ascendancy "${a.name}" belongs to the class "${a.className}", not to "${cls.resolvedName}".`,
        evidence: null,
        evidenceLevel: null,
        blocking: true,
      });
    }
  }

  // Weapon in-game flag (D-043). The ID does not change. A must_use weapon that is not in the game blocks. Another mode gets a note only.
  let hardNotInGame = 0;
  const weapons = [{ slot: "weapon", item: weapon }, ...(offHand === undefined ? [] : [{ slot: "offHand", item: offHand }])];
  for (const { slot, item } of weapons) {
    const path = `${slot}.requestedName`;
    const wt = objects.weaponTypes.find((w) => w.id === item.resolvedId);
    if (wt !== undefined && wt.inGame.state === "not-in-game") {
      const [first, ...rest] = wt.inGame.evidence.split("\n");
      const note = `weapon type ${wt.id} is not in the game (${first}). ${rest.length > 0 ? `More evidence: ${rest.join("; ")}. ` : ""}Source: ${wt.inGame.source}.`;
      const entry = report.find((e) => e.path === path && e.status === "resolved")!;
      entry.notInGame = true;
      entry.note = note;
      if (item.mode === "must_use") {
        entry.blocking = true;
        hardNotInGame++;
      } else notes.push(`Weapon: ${note}`);
    }

    // The status of a family with no in-game candidate stays ambiguous.
    if (item.status === "ambiguous" && item.familyMatch === true && item.candidates.length > 0) {
      const states = item.candidates.map((c) => objects.weaponTypes.find((w) => w.id === c)?.inGame.state);
      if (states.every((x) => x === "not-in-game")) {
        const note = `every candidate is not in the game (${item.candidates.join(", ")}; owner-verified 2026-12-16 in the flag evidence)`;
        const entry = report.find((e) => e.path === path && e.status === "ambiguous")!;
        entry.notInGame = true;
        entry.note = note;
        if (item.mode === "must_use") hardNotInGame++;
        else notes.push(`Weapon: ${note}`);
      }
    }
  }

  // Weapon and Unarmed check (D-041). Unarmed must_use and a Martial or Caster weapon must_use cannot both hold.
  // A family name (for example Sword) has more than one candidate. When every candidate is Martial or Caster, the conflict holds for all of them.
  const conflictsWithUnarmed = (weaponClass: WeaponClass | null): boolean => weaponClass === "martial" || weaponClass === "caster";
  for (const { slot, item } of weapons) {
    if (intent.unarmed.mode !== "must_use" || item.mode !== "must_use") continue;

    const path = `${slot}.requestedName`;
    const candidates = item.candidates.map((id) => classOf(id));
    if (item.status === "ambiguous" && candidates.length > 0 && candidates.every(conflictsWithUnarmed)) {
      report.push({
        path,
        section: "hard",
        mode: "must_use",
        requestedName: item.requestedName!,
        status: "conflict",
        rule: null,
        resolvedType: "weaponType",
        resolvedId: null,
        candidates: item.candidates,
        reason: `Conflict between ${path} and unarmed.mode. The build must be Unarmed (no equipped Martial or Caster Weapon). The name "${item.requestedName}" is ambiguous. All ${item.candidates.length} candidates are Martial or Caster Weapons (${item.candidates.map((c, i) => `${c} ${candidates[i]}`).join(", ")}), so every candidate conflicts.`,
        evidence: null,
        evidenceLevel: null,
        blocking: true,
      });
    } else if (conflictsWithUnarmed(item.weaponClass)) {
      report.push({
        path,
        section: "hard",
        mode: "must_use",
        requestedName: item.requestedName!,
        status: "conflict",
        rule: null,
        resolvedType: "weaponType",
        resolvedId: item.resolvedId,
        candidates: [],
        reason: `Conflict between ${path} and unarmed.mode. The build must be Unarmed (no equipped Martial or Caster Weapon). The required weapon "${item.resolvedName}" is a ${item.weaponClass === "martial" ? "Martial" : "Caster"} Weapon.`,
        evidence: null,
        evidenceLevel: null,
        blocking: true,
      });
    } else if (item.weaponClass === "unknown") {
      notes.push(`${slot === "weapon" ? "Weapon" : "Off-hand weapon"} and Unarmed not checked: the weapon type "${item.resolvedName}" is in neither the Martial list nor the Caster list. The code does not take it as Martial. Check it by hand.`);
    }
  }
  if (offHand?.resolvedId != null && equipmentPair !== null && equipmentPair.state !== "allowed") {
    const message = equipmentPair.source === null ? equipmentPair.message : `${equipmentPair.message} Source: ${equipmentPair.source}.`;
    if (equipmentPair.state === "warning") notes.push(`Off-hand warning: ${message}`);
    else {
      report.push({
        path: "offHand.requestedName",
        section: "hard",
        mode: "must_use",
        requestedName: offHand.requestedName!,
        status: "conflict",
        rule: null,
        resolvedType: isOffHandItem(offHand.resolvedId) ? "offHandItem" : "weaponType",
        resolvedId: offHand.resolvedId,
        candidates: [],
        reason: message,
        evidence: equipmentPair.source,
        evidenceLevel: null,
        blocking: true,
      });
    }
  }

  // Unarmed state (D-038). The keyword Unarmed holds the rule text.
  const unarmedKw = objects.keywords.find((k) => k.id === "Unarmed");
  const unarmed: MappedIntent["hard"]["unarmed"] = {
    mode: intent.unarmed.mode,
    status: unarmedKw === undefined ? "unresolved" : "resolved",
    keywordId: unarmedKw?.id ?? null,
    definition: unarmedKw?.definition ?? null,
  };

  /** Why the main skill cannot use a selected record. Additional skills do not use this check. */
  const mainRecordProblem = (requestedName: string, record: ObjectSet["skills"][number]): { reason: string; refused?: true } | null => {
    if (record.displayName.trim().toLowerCase() !== requestedName.trim().toLowerCase()) return { reason: `The selected skill record has the name "${record.displayName}", not "${requestedName}". Select the skill again.` };
    if (options?.mainSkillIds?.has(record.id) === false) return { reason: `${record.displayName} from this source can only be an additional skill. Choose the ${record.displayName} from the main skill list.`, refused: true };
    return null;
  };

  type SkillRequest = { requestedName: string; selection?: { recordId: string; snapshotId: string } | undefined };

  /** Why no skill menu offers the named skill (preview/skill-visibility.ts). null when a menu offers a record for it, or when no record fits. */
  const refusedReason = (idx: NameIndex, skill: SkillRequest): string | null => {
    let id = skill.selection?.recordId;
    if (id === undefined && resolveName(idx, skill.requestedName, null, synonyms, modifiers).status === "unresolved") {
      const refused = resolveName(refusedIdx, skill.requestedName, null, [], null);
      id = refused.status === "resolved" ? refused.id : refused.status === "ambiguous" ? refused.candidates[0] : undefined;
    }
    const record = objects.skills.find((x) => x.id === id);
    return record === undefined ? null : refusal(record);
  };

  /** A selected record wins over the name. The main skill and the additional skills use this function. */
  const selectedSkill = (idx: NameIndex, skill: SkillRequest, section: ReportSection, mode: IntentMode | null, path: string, gemDefault = false, recordProblem: typeof mainRecordProblem = () => null): Mapped => {
    const refused = refusedReason(idx, skill);
    if (refused !== null) {
      report.push({ path, section, mode, requestedName: skill.requestedName, status: "unresolved", rule: null, resolvedType: null, resolvedId: null, candidates: [], reason: refused, evidence: null, evidenceLevel: null, blocking: section === "hard" });
      return { requestedName: skill.requestedName, status: "unresolved", resolvedId: null, resolvedName: null, rule: null, candidates: [], reason: refused, refused: true };
    }
    if (skill.selection === undefined) return run(idx, section, mode, path, skill.requestedName, false, gemDefault);
    const record = objects.skills.find((item) => item.id === skill.selection!.recordId);
    const problem = skill.selection.snapshotId !== snapshotIdOf(objects) || record === undefined
      ? { reason: "The selected skill record is not present in this snapshot. Select it again." } : recordProblem(skill.requestedName, record);
    const valid = problem === null;
    const reason = problem?.reason ?? null;
    const result: Mapped = { requestedName: skill.requestedName, status: valid ? "resolved" : "unresolved", resolvedId: valid ? record!.id : null, resolvedName: valid ? record!.displayName : null, rule: valid ? "snapshot-selection" : null, candidates: [], reason, ...(problem?.refused ? { refused: true } : {}) };
    report.push({ path, section, mode, requestedName: skill.requestedName, status: result.status, rule: result.rule, resolvedType: valid ? "skill" : null, resolvedId: result.resolvedId, candidates: [], reason, evidence: null, evidenceLevel: null, blocking: !valid && section === "hard" });
    return result;
  };

  // Main skill and its source (D-036).
  const ms = intent.target.mainSkill;
  const sourceType: SourceType = ms.sourceType ?? "unspecified";
  let mainMapped: Mapped;
  let sourceCheck: SourceCheck;
  if (ms.requestedName === null) {
    mainMapped = notRequested;
    sourceCheck = "not-requested";
  } else if (sourceType !== "gem" && sourceType !== "unspecified" && refusedReason(mainSkillIdx, { requestedName: ms.requestedName, selection: ms.selection }) === null) {
    const reason = `Source not checkable yet. Phase 2B checks only the source types gem and unspecified. This source type is ${sourceType}.`;
    report.push({
      path: "target.mainSkill.requestedName",
      section: "hard",
      mode: ms.mode,
      requestedName: ms.requestedName,
      status: "not-checkable",
      rule: null,
      resolvedType: null,
      resolvedId: null,
      candidates: [],
      reason,
      evidence: null,
      evidenceLevel: null,
      blocking: false,
    });
    mainMapped = { requestedName: ms.requestedName, status: "not-checkable", resolvedId: null, resolvedName: null, rule: null, candidates: [], reason };
    sourceCheck = "not-checkable-yet";
  } else {
    mainMapped = selectedSkill(mainSkillIdx, { requestedName: ms.requestedName, selection: ms.selection }, "hard", ms.mode, "target.mainSkill.requestedName", intentVersionHas(intent.schemaVersion, MAIN_SKILL_SOURCE_VERSION), mainRecordProblem);
    sourceCheck = mainMapped.status === "resolved" ? "gem-found" : mainMapped.status === "ambiguous" ? "gem-ambiguous" : "gem-not-found";
    if (mainMapped.status === "unresolved" && mainMapped.refused === undefined && sourceType === "unspecified" && ms.selection === undefined) {
      // The source is open, so another source can still hold the skill. Say so.
      const e = report[report.length - 1]!;
      e.reason = `${e.reason ?? ""} The source type is unspecified, so a source other than a gem can still exist.`;
      mainMapped = { ...mainMapped, reason: e.reason };
    }
  }

  const rules = (list: BuildIntent["hardRequirements"], listName: string, mode: "must_use" | "must_not_use"): MappedMechanicRule[] =>
    list.map((r, i) => ({
      ...run(keywordIdx, "hard", mode, `${listName}[${i}].requestedMechanic`, r.requestedMechanic, true),
      mode,
      scope: [...r.scope],
      semanticMatchRequired: r.semanticMatchRequired,
    }));
  const requiredMechanics = rules(intent.hardRequirements, "hardRequirements", "must_use");
  const excludedMechanics = rules(intent.exclusions, "exclusions", "must_not_use");

  const prefMechanics = intent.preferences.map((p, i) => ({
    ...run(keywordIdx, "preference", null, `preferences[${i}].mechanic`, p.mechanic, true),
    weight: p.weight,
  }));

  // After resolution, the same ID must not be in two conflicting lists. Names can differ ("Projectile" and "Projectiles").
  const conflict = (path: string, name: string, mode: IntentMode | null, section: ReportSection, id: string, otherPath: string): void => {
    const [type, noun] = id.startsWith("modifier:") ? (["modifier", "modifier"] as const) : isBuildTagId(id) ? (["buildTag", "build tag"] as const) : (["keyword", "keyword"] as const);
    report.push({
      path,
      section,
      mode,
      requestedName: name,
      status: "conflict",
      rule: null,
      resolvedType: type,
      resolvedId: id,
      candidates: [],
      reason: `This name resolves to the ${noun} "${id}", which ${otherPath} also names. A mechanic cannot be required and excluded, or excluded and preferred.`,
      evidence: null,
      evidenceLevel: null,
      blocking: true,
    });
  };
  excludedMechanics.forEach((x, i) => {
    if (x.resolvedId === null) return;
    const path = `exclusions[${i}].requestedMechanic`;
    requiredMechanics.forEach((r, j) => {
      if (r.resolvedId === x.resolvedId) conflict(path, x.requestedName!, "must_not_use", "hard", x.resolvedId!, `hardRequirements[${j}].requestedMechanic`);
    });
    prefMechanics.forEach((p, j) => {
      if (p.resolvedId === x.resolvedId) conflict(`preferences[${j}].mechanic`, p.requestedName!, null, "preference", p.resolvedId!, path);
    });
  });

  // Twin note: an exact name reaches one keyword, and a tag display with the same name points to another keyword. Exact wins (owner, D-041). The note shows the other keyword.
  const twinsByName = new Map<string, string[]>();
  for (const t of tagDisplayInfo(objects, keywordIdx.lower).twins) if (t.kind === "other-keyword-name") twinsByName.set(t.display.toLowerCase(), t.keywordIds);
  const twinNote = (path: string, m: Mapped): void => {
    if (m.status !== "resolved" || m.rule !== "exact" || m.requestedName === null || m.resolvedId === null) return;
    const ids = twinsByName.get(m.requestedName.toLowerCase());
    if (ids === undefined || !ids.includes(m.resolvedId)) return;
    const others = ids.filter((id) => id !== m.resolvedId);
    if (others.length > 0) notes.push(`Twin name at ${path}: "${m.requestedName}" resolves by the exact rule to the keyword "${m.resolvedId}". A tag display with the same name also points to "${others.join('", "')}". The exact rule wins.`);
  };
  requiredMechanics.forEach((m, i) => twinNote(`hardRequirements[${i}].requestedMechanic`, m));
  excludedMechanics.forEach((m, i) => twinNote(`exclusions[${i}].requestedMechanic`, m));
  prefMechanics.forEach((m, i) => twinNote(`preferences[${i}].mechanic`, m));

  const additionalSkillIdx = intentVersionHas(intent.schemaVersion, ADDITIONAL_SKILLS_VERSION) ? mainSkillIdx : skillIdx;
  const requiredSkills = (intent.requiredSkills ?? []).map((s, i) => selectedSkill(additionalSkillIdx, s, "hard", "must_use", `requiredSkills[${i}].requestedName`));
  const inspirationSkills = intent.inspirationSkills.map((s, i) => selectedSkill(additionalSkillIdx, s, "inspiration", null, `inspirationSkills[${i}].requestedName`));
  for (const entry of report) {
    if (entry.path.startsWith("requiredSkills[")) entry.blocking = false;
  }

  const { manualCombatActionLimit, ...softPlaystyle } = intent.playstyle;

  const byStatus: Record<ReportStatus, number> = { resolved: 0, unresolved: 0, ambiguous: 0, "not-requested": 0, "not-checkable": 0, conflict: 0 };
  const byRule: Record<string, number> = {};
  for (const e of report) {
    byStatus[e.status]++;
    if (e.status === "resolved" && e.rule !== null) byRule[e.rule] = (byRule[e.rule] ?? 0) + 1;
  }

  const gp = intent.gamePatch;
  if (gp === null || gp === undefined) notes.push("gamePatch not checked: the Build Intent gives no game patch.");
  else if (/^<.*>$/.test(gp.trim())) notes.push(`gamePatch not checked: the value "${gp}" is a placeholder.`);
  else if (gp.trim() !== objects.patch) notes.push(`gamePatch differs: the Build Intent says "${gp}". The snapshot patch label is "${objects.patch}".`);

  const result: MappedIntent = {
    schemaVersion: INTENT_SCHEMA_VERSION,
    snapshot: {
      snapshotId: snapshotIdOf(objects),
      objectsSchemaVersion: objects.schemaVersion,
      patch: objects.patch,
      hasUnverifiedPatch: objects.hasUnverifiedPatch,
      sources: objects.sources.map((s) => ({ sourceId: s.sourceId, commit: s.commit })),
      ...(modifiers !== null && report.some((e) => e.rule === "modifier") ? { modifiers: { schemaVersion: modifiers.schemaVersion, nameRule: modifiers.nameRule, patch: modifiers.patch } } : {}),
    },
    gamePatch: intent.gamePatch ?? null,
    acquisitionMode: intent.acquisitionMode,
    hard: {
      class: cls,
      ascendancy: asc,
      weapon,
      ...(offHand === undefined ? {} : { offHand }),
      equipmentPair,
      unarmed,
      mainSkill: { ...mainMapped, mode: ms.mode, sourceType, sourceCheck },
      requiredSkills,
      requiredMechanics,
      excludedMechanics,
      manualCombatActionLimit,
      ...(intent.lockedPassives === undefined ? {} : { lockedPassives: [...intent.lockedPassives] }),
    },
    preferences: { mechanics: prefMechanics, playstyle: softPlaystyle, ...(intent.defences === undefined ? {} : { defences: intent.defences }) },
    inspiration: { skills: inspirationSkills },
    campaign: intent.campaign,
    playerDescription: intent.playerDescription,
    report,
    notes,
    summary: {
      byStatus,
      byRule,
      blocking: report.filter((e) => e.blocking).length,
      hardNotCheckedYet: report.filter((e) => e.section === "hard" && e.status === "not-checkable").length,
      hardNotInGame,
    },
  };
  assertHardPreserved(intent, result);
  return result;
}

/** A hard requirement must keep its mode and its list. A preference must not take one. This check stops a bug from hiding a downgrade. */
export function assertHardPreserved(intent: BuildIntent, out: MappedIntent): void {
  const fail = (what: string): never => {
    throw new Error(`Internal error: a hard requirement changed (${what}).`);
  };
  if (out.hard.class.mode !== intent.character.class.mode) fail("character.class");
  if (out.hard.ascendancy.mode !== intent.character.ascendancy.mode) fail("character.ascendancy");
  if (out.hard.weapon.mode !== intent.weapon.mode) fail("weapon");
  if (out.hard.offHand?.mode !== intent.offHand?.mode || out.hard.offHand?.requestedName !== intent.offHand?.requestedName) fail("offHand");
  if (out.hard.unarmed.mode !== intent.unarmed.mode) fail("unarmed");
  if (out.hard.mainSkill.mode !== intent.target.mainSkill.mode) fail("target.mainSkill");
  if (out.hard.manualCombatActionLimit !== intent.playstyle.manualCombatActionLimit) fail("playstyle.manualCombatActionLimit");
  const same = (a: readonly (string | number)[], b: readonly (string | number)[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
  if (!same(out.hard.lockedPassives ?? [], intent.lockedPassives ?? [])) fail("lockedPassives");
  if (!same(out.hard.requiredMechanics.map((x) => `${x.mode}:${x.requestedName}`), intent.hardRequirements.map((x) => `must_use:${x.requestedMechanic}`))) fail("hardRequirements");
  if (!same(out.hard.excludedMechanics.map((x) => `${x.mode}:${x.requestedName}`), intent.exclusions.map((x) => `must_not_use:${x.requestedMechanic}`))) fail("exclusions");
  if (!same(out.preferences.mechanics.map((x) => `${x.weight}:${x.requestedName}`), intent.preferences.map((x) => `${x.weight}:${x.mechanic}`))) fail("preferences");
}

// ---- Output ----

/** Sort object keys, deep. Arrays keep their order. (Same rule as serializeObjects in the objects layer.) */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (typeof v === "object" && v !== null) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort(cmp)) o[k] = canonical((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
}

/** Stable JSON text of a mapped intent: sorted keys, 2-space indent, final newline. */
export function serializeMappedIntent(m: MappedIntent): string {
  return JSON.stringify(canonical(m), null, 2) + "\n";
}
