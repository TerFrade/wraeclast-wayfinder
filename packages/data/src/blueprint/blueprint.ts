// The build input blueprint (phase 2E, D-053 and D-055). One object holds each value that the player entered, with a state.
// The skill ranking reads the player input only from this object.
// The output is a pure function of the Build Intent, the mapped intent, the object set and the game data. It has no timestamp.

import { z } from "zod";
import { assertHardPreserved, mapIntent, type Mapped, type MappedIntent, type MappedMechanicRule, type MapStatus, type NameRule } from "../intent/map.js";
import { buildIntentSchema, type BuildIntent, type IntentMode, type SourceType, type WeightLevel } from "../intent/schema.js";
import type { EvidenceLevel } from "../intent/synonyms.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { EquipmentPairCheck } from "../rank/weapon-pairs.js";
import { makeFilters, type GameData } from "./filters.js";
import { hasAnswers, LEVEL_POINTS, sameTarget, scopedTarget, targetOf, ailmentOf, type Evidence, type Target } from "./rules.js";

/** Version of the blueprint. Change it when a field or a rule changes. */
export const BLUEPRINT_SCHEMA_VERSION = "4.2b.1";

/**
 * used: the value has an effect on the skill list now, with your other choices. not used yet: the tool keeps it, but nothing acts on it.
 * not recognised: the tool does not know the name, or more than one object fits. not given: the field is empty.
 */
export const ENTRY_STATES = ["used", "not used yet", "not recognised", "not given"] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

/** Each state other than "used" has a reason. A "used" entry has one only when its effect needs words. */
export interface Stated {
  state: EntryState;
  reason: string | null;
}

export interface Field<V> extends Stated {
  value: V;
}

/** A name that the player gave, and what the mapper found for it. */
export interface NameEntry extends Stated {
  requestedName: string | null;
  selection?: { recordId: string; snapshotId: string };
  status: MapStatus;
  resolvedId: string | null;
  resolvedName: string | null;
  /** The IDs that fit, when the name is ambiguous. */
  candidates: string[];
  /** The reason of the mapper. null when the name resolved or is absent. The ranking shows it. The JSON output leaves it out. */
  mapReason: string | null;
  /** The mapper rule that resolved the name. null when the name did not resolve. */
  rule: NameRule | null;
  /** The evidence of a synonym or a modifier alias. null for each other rule. */
  evidenceLevel: EvidenceLevel | null;
}

export type ChoiceEntry = NameEntry & { mode: IntentMode };

export interface RuleEntry extends NameEntry {
  mode: "must_use" | "must_not_use";
  /** What the skill list matches with. */
  target: Target;
  scope: Field<string[]> & { note: string | null };
  semanticMatchRequired: Field<boolean>;
}

export interface PreferenceEntry extends NameEntry {
  level: WeightLevel;
  /** The number of the level: low 1, medium 2, high 4. */
  points: number;
  keywordId: string | null;
  tagIds: string[];
  /** How the preference gives a score. null when it gives none by rule. */
  match: Evidence | null;
  /** Why the preference gives no score by rule. null when match is not null. The ranking shows it. */
  matchReason: string | null;
}

export interface ListEntry<T> extends Stated {
  items: T[];
}

export interface Blueprint {
  blueprintSchemaVersion: typeof BLUEPRINT_SCHEMA_VERSION;
  snapshot: MappedIntent["snapshot"];
  /** The blocking entries of the mapper report. */
  blocking: string[];
  /** The notes of the mapper. */
  notes: string[];
  file: { exampleOnly: Field<boolean | null>; schemaVersion: Field<string>; gamePatch: Field<string | null> };
  acquisitionMode: Field<string>;
  character: { class: ChoiceEntry; ascendancy: ChoiceEntry };
  weapon: ChoiceEntry;
  offHand: ChoiceEntry | null;
  equipmentPair: EquipmentPairCheck | null;
  unarmed: Stated & { mode: IntentMode; keywordId: string | null };
  /** notLocked tells why the tool did not lock a required main skill. */
  mainSkill: NameEntry & { mode: "must_use" | "engine_select"; sourceType: Field<SourceType>; notLocked: string | null };
  likedSkills: ListEntry<NameEntry>;
  requiredSkills: ListEntry<NameEntry>;
  hardRequirements: ListEntry<RuleEntry>;
  exclusions: ListEntry<RuleEntry>;
  preferences: ListEntry<PreferenceEntry>;
  defences: { main: Field<string | null>; second: Field<string | null> };
  /** The IDs of the notables and keystones that the player locked. */
  lockedPassives: Field<number[]>;
  playstyle: {
    manualCombatActionLimit: Field<number | null>;
    preferSimpleRotation: Field<boolean>;
    clearFocus: Field<WeightLevel>;
    bossFocus: Field<WeightLevel>;
    defensivePreference: Field<string>;
  };
  campaign: { scope: Field<string>; generateMilestones: Field<boolean>; allowTemporaryBridgeSetup: Field<boolean> };
  playerDescription: Field<string>;
}

const USED: Stated = { state: "used", reason: null };
const waits = (reason: string): Stated => ({ state: "not used yet", reason });
const unknown = (reason: string): Stated => ({ state: "not recognised", reason });
const empty = (reason: string): Stated => ({ state: "not given", reason });

/** The data has a mechanic tag with this ID or display name. A tag can have no keyword and no skill, and then its name does not resolve. */
export const isMechanicTagName = (name: string, objects: Pick<ObjectSet, "tags">): boolean => {
  const key = name.trim().toLowerCase();
  return objects.tags.some((t) => t.class === "mechanic" && (t.id.toLowerCase() === key || t.display?.toLowerCase() === key));
};

/** The state of a name that did not resolve. null when the name resolved. tags is for a mechanic name only. */
function nameProblem(m: Mapped, tags?: Pick<ObjectSet, "tags">): Stated | null {
  if (m.refused === true) return unknown(m.reason!);
  if (m.status === "unresolved") {
    return unknown(tags !== undefined && isMechanicTagName(m.requestedName ?? "", tags) ? "The data has a skill tag with this name, but the tool cannot use it." : "The tool does not know this name.");
  }
  if (m.status !== "ambiguous") return null;
  if (m.familyMatch === true) return unknown("This word names a weapon family. The tool does not pick one. Use one of the candidates.");
  return unknown("More than one thing has this name. The tool does not pick one.");
}

function listEntry<T extends Stated>(items: T[]): ListEntry<T> {
  if (items.length === 0) return { ...empty("The list is empty."), items };
  if (items.some((x) => x.state === "used")) return { ...USED, items };
  if (items.every((x) => x.state === "not recognised")) return { ...unknown("The tool knows no name in this list."), items };
  return { ...waits("No entry in this list has an effect now. Read each entry."), items };
}

const NO_CLASS_FILTER = "The tool does not filter by class or ascendancy.";

/** One exclusion or hard requirement that the filters can apply. */
interface Filter {
  name: string;
  removes: (s: SkillObject) => boolean;
  /** The skill stays, but this filter adds a warning to it. */
  marks: (s: SkillObject) => boolean;
  /** This filter adds a CONFLICT or a warning to the locked main skill. */
  marksLocked: boolean;
}

/** The filter changes the list: it removes or warns a skill that the other filters keep. */
const changes = (f: Filter, others: readonly Filter[], skills: readonly SkillObject[]): boolean =>
  f.marksLocked || skills.some((s) => (f.removes(s) || f.marks(s)) && !others.some((o) => o.removes(s)));

export function makeBlueprint(intent: BuildIntent, mapped: MappedIntent, objects: ObjectSet, data: GameData): Blueprint {
  // The intent and the mapped intent must be the same input.
  assertHardPreserved(intent, mapped);
  const tool = makeFilters(objects, data);
  const { listed } = tool;

  /** The name, what the mapper found for it, and how. */
  const nameParts = (m: Mapped, path: string): Omit<NameEntry, "state" | "reason"> => {
    const report = mapped.report.find((e) => e.path === path && e.status === "resolved");
    return {
      requestedName: m.requestedName,
      status: m.status,
      resolvedId: m.resolvedId,
      resolvedName: m.resolvedName,
      candidates: m.candidates,
      mapReason: m.reason,
      rule: m.rule,
      evidenceLevel: report?.evidenceLevel ?? (m.modifier?.alias?.evidenceLevel as EvidenceLevel | undefined) ?? null,
    };
  };

  const h = mapped.hard;
  const locked = tool.lockedSkill(h.mainSkill);
  const weaponId = tool.requiredWeapon(h.weapon);
  const offHandId = h.offHand === undefined ? null : tool.requiredWeapon(h.offHand);
  const weaponKeeps = (s: SkillObject): boolean => tool.weaponKeeps(tool.answerOf(s, weaponId, offHandId, h.equipmentPair));
  const pool = listed.filter((s) => s !== locked);
  const weaponKept = pool.filter(weaponKeeps);

  // ---- Hard requirements and exclusions ----

  const rules = (list: MappedMechanicRule[], path: string) => list.map((r, i) => ({ r, path: `${path}[${i}].requestedMechanic`, target: scopedTarget(r, objects) }));
  type Item = ReturnType<typeof rules>[number];
  const required = rules(h.requiredMechanics, "hardRequirements");
  const excluded = rules(h.excludedMechanics, "exclusions");
  /** The skill passes each exclusion and each hard requirement. */
  const passes = (s: SkillObject): boolean => !excluded.some((x) => tool.excluded(s, x.target)) && required.every((x) => tool.meets(s, x.target));
  /** The skills that stay after each filter. The ranking ranks these. */
  const ranked = weaponKept.filter(passes);

  /** Why the filters cannot apply a rule. null when they can. */
  const cannot = ({ r, target }: Item): Stated | null => {
    const problem = nameProblem(r, objects);
    if (problem !== null) return problem;
    if (!r.scope.includes("skills")) return waits(`The tool reads only the scope "skills". This entry has the scope ${r.scope.join(", ")}.`);
    if (r.rule === "modifier") return waits(`"${r.resolvedName}" is a modifier. The tool cannot check a modifier yet.`);
    const usable = hasAnswers(target) || (r.mode === "must_not_use" && target.keywordId !== null);
    return usable ? null : waits("This mechanic has no tag. The tool cannot check this requirement yet.");
  };
  const filterOf = ({ r, target }: Item): Filter => {
    const name = r.requestedName!;
    if (r.mode === "must_use") {
      return { name, removes: (s) => !tool.meets(s, target), marks: () => false, marksLocked: locked !== undefined && !tool.meets(locked, target) };
    }
    const marks = (s: SkillObject): boolean => tool.warned(s, target) || tool.decision(s, target) === "unsure";
    return { name, removes: (s) => tool.excluded(s, target), marks, marksLocked: locked !== undefined && (tool.excluded(locked, target) || marks(locked)) };
  };

  const states = new Map<Item, Stated>();
  const filters: { item: Item; f: Filter }[] = [];
  for (const list of [required, excluded]) {
    const first: Item[] = [];
    for (const item of list) {
      const no = cannot(item);
      if (no !== null) {
        states.set(item, no);
        continue;
      }
      // One mechanic counts one time in one list.
      const same = first.find((o) => sameTarget(o.target, item.target));
      if (same !== undefined) {
        states.set(item, waits(`"${same.r.requestedName}" names the same mechanic as "${item.r.requestedName}". The mechanic counts one time. This entry removes no other skill. It can repeat a warning.`));
        continue;
      }
      first.push(item);
      filters.push({ item, f: filterOf(item) });
    }
  }
  // Two filters can do the same work. Then the first one stays used, and the other one says why it is not.
  let active = filters.filter((x) => changes(x.f, [], weaponKept));
  for (const x of [...active].reverse()) {
    if (!changes(x.f, active.filter((o) => o !== x).map((o) => o.f), weaponKept)) active = active.filter((o) => o !== x);
  }
  for (const x of filters) {
    if (active.includes(x)) states.set(x.item, USED);
    else if (changes(x.f, [], weaponKept)) {
      const by = active.filter((o) => weaponKept.some((s) => (x.f.removes(s) || x.f.marks(s)) && o.f.removes(s))).map((o) => `"${o.f.name}"`);
      states.set(x.item, waits(`Other choices already do this: ${by.join(", ")}. So this entry changes nothing now.`));
    } else if (changes(x.f, [], pool)) states.set(x.item, waits("Your weapon choice already removes each skill that this entry can change."));
    else states.set(x.item, waits(x.item.r.mode === "must_use" ? "Each skill in the data has this mechanic. So the tool removes no skill." : "No skill has this mechanic in the data. So the tool removes no skill."));
  }

  const rule = (item: Item): RuleEntry => {
    const { r, path, target } = item;
    const state = states.get(item)!;
    const inScope = r.scope.includes("skills");
    const extra = r.scope.filter((x) => x !== "skills");
    return {
      mode: r.mode,
      ...nameParts(r, path),
      ...state,
      target,
      scope: {
        value: r.scope,
        ...(state.state === "used" ? USED : waits(inScope ? "The entry has no effect now." : 'The tool reads only the scope "skills".')),
        note: state.state === "used" && extra.length > 0 ? 'Only the part "skills" has an effect now.' : null,
      },
      semanticMatchRequired: { value: r.semanticMatchRequired, ...waits("This setting asks the tool to match what a mechanic does, not only its name. The tool cannot do this yet.") },
    };
  };
  const requirements = required.map(rule);
  const exclusions = excluded.map(rule);

  // ---- Preferences ----

  /** The skill text is evidence for this keyword in at least one skill. */
  const named = (keywordId: string): boolean => listed.some((s) => tool.textEvidence(s, { keywordId, tagIds: [], reason: null }));
  const drafts = mapped.preferences.mechanics.map((p, i) => {
    const t = targetOf(p, objects);
    let match: Evidence | null = t.buildTagId !== undefined ? "build" : t.tagIds.length > 0 ? "tag" : null;
    // reason is the text of the ranking. why is the text of the blueprint.
    let reason = t.reason;
    let why = "This mechanic has no tag.";
    if (exclusions.some((x) => sameTarget(t, x.target))) {
      match = null;
      reason = t.modifierId !== undefined || t.buildTagId !== undefined ? `The Build Intent also excludes "${p.requestedName}".` : `The Build Intent also excludes the keyword "${t.keywordId}".`;
      why = "You also exclude this mechanic.";
    } else if (t.modifierId !== undefined) {
      reason = tool.effectProblem(listed, t, p.resolvedName!);
      if (reason === null && !ranked.some((s) => tool.matchOf(s, "effect", t) !== null)) reason = "Your other choices leave no skill in the list that gets points for this effect.";
      if (reason === null) match = "effect";
      else why = reason;
    } else if (ailmentOf(t) !== null) {
      if (listed.some((s) => tool.matchOf(s, "causes", t) !== null)) {
        match = "causes";
        reason = null;
      } else {
        reason = `The tool found no skill that can cause or use ${p.resolvedName}.`;
        why = reason;
      }
    } else if (match === null && t.keywordId !== null) {
      // No mechanic tag exists for the keyword. The skill text is the only evidence.
      if (named(t.keywordId)) {
        match = "text";
        reason = null;
      } else {
        const negative = listed.some((s) => tool.textOnly(s, t));
        reason = `${reason} ${negative ? "Each skill text that names it is a negative mention." : "No skill text names it."}`;
        why = `This mechanic has no tag. ${negative ? "Each skill text that names it says no to it." : "No skill text names it."}`;
      }
    }
    return { p, path: `preferences[${i}].mechanic`, t, match, reason, why, points: LEVEL_POINTS[p.weight] };
  });
  // Two names can resolve to the same keyword or modifier. Use the highest level once.
  for (const w of drafts) {
    if (w.match === null) continue;
    const best = drafts.filter((o) => o.match !== null && (o === w || sameTarget(o.t, w.t))).sort((a, b) => b.points - a.points)[0]!;
    if (best !== w) {
      w.match = null;
      w.reason = `"${best.p.requestedName}" names the same mechanic as "${w.p.requestedName}". The mechanic counts one time.`;
      w.why = w.reason;
    }
  }
  /** The skills that a list shows. */
  const shown = locked === undefined ? ranked : [locked, ...ranked];
  const preferences = drafts.map(({ p, path, t, match, reason, why, points }): PreferenceEntry => {
    const state = (): Stated => {
      if (ranked.some((s) => tool.matchOf(s, match, t) !== null)) return USED;
      let text = why;
      if (match !== null) {
        text = listed.some((s) => tool.matchOf(s, match, t) !== null) ? "Your other choices leave no skill that this preference matches." : `No skill has ${match === "build" ? `"${p.resolvedName}"` : `the tag ${t.tagIds.join(", ")}`} in the data.`;
        text += " So it gives no points.";
      }
      // The ranking can still add a note to a skill for this word.
      const textScores = drafts.some((o) => (o.match === "text" || o.match === "causes") && o.t.keywordId === t.keywordId);
      const notes = shown.some((s) => (match !== null && tool.decision(s, t) === "unsure") || (!textScores && tool.decision(s, t) === null && tool.textEvidence(s, t)));
      return waits(notes ? `${text} The tool can still add a note about it to a skill.` : text);
    };
    return { ...nameParts(p, path), ...(nameProblem(p, objects) ?? state()), level: p.weight, points, keywordId: t.keywordId, tagIds: t.tagIds, match, matchReason: match === null ? reason : null };
  });

  // ---- Character, main skill and the other fields ----

  const choice = (m: Mapped & { mode: IntentMode }, path: string, apply: () => Stated): ChoiceEntry => ({
    mode: m.mode,
    ...nameParts(m, path),
    ...(m.requestedName === null ? empty("The tool selects.") : (nameProblem(m) ?? apply())),
  });
  const weaponState = (): Stated => {
    if (h.weapon.mode !== "must_use") return waits("The tool does not apply an excluded weapon.");
    // Each shown skill tells if the weapon can use it.
    const drops = pool.some((s) => !weaponKeeps(s) && passes(s));
    return drops || shown.length > 0 ? USED : waits("Your other choices leave no skill for this weapon filter.");
  };
  const main = h.mainSkill;
  const sourceType = intent.target.mainSkill.sourceType ?? "unspecified";
  const uncheckable = main.status === "not-checkable";
  /** With an open source, the tool locks this name. So this source type stops the lock. */
  const stopsLock = uncheckable && mapIntent({ ...intent, target: { mainSkill: { ...intent.target.mainSkill, sourceType: "unspecified" } } }, objects).hard.mainSkill.status === "resolved";
  const mainState = (): Stated => {
    if (main.requestedName === null) return empty("The tool selects.");
    if (uncheckable) return waits(`The tool cannot check a main skill from the source type "${sourceType}" yet. So it does not lock the skill.`);
    const problem = nameProblem(main);
    if (problem === null) return USED;
    return sourceType === "unspecified" && main.status === "unresolved" && main.refused === undefined ? unknown("The tool does not know this name as a skill gem. The skill can come from a different source.") : problem;
  };
  const sourceState = (): Stated => {
    if (sourceType === "unspecified") return empty("The source is open.");
    if (main.requestedName === null) return waits("You gave no main skill name.");
    if (stopsLock) return { state: "used", reason: "This source type stops the lock of your main skill. The tool cannot check this source yet." };
    if (uncheckable) return waits("The tool cannot check this source yet. It cannot lock this name with a different source either.");
    return waits("The tool looks up the name as a gem. The list is the same with no source type.");
  };
  const given = <V>(value: V, reason: string): Field<V> => ({ value, ...waits(reason) });
  const defence = (value: string | null | undefined, open: string): Field<string | null> => ((value ?? null) === null ? { value: null, ...empty(open) } : given(value!, "The skill list does not use the defences. The passive tree uses them."));
  const playstyle = (value: boolean | string): Field<never> => ({ value: value as never, ...waits("The tool does not apply the playstyle.") });
  const campaign = (value: boolean | string): Field<never> => ({ value: value as never, ...waits("The tool does not model the campaign yet.") });

  const bp: Blueprint = {
    blueprintSchemaVersion: BLUEPRINT_SCHEMA_VERSION,
    snapshot: mapped.snapshot,
    blocking: mapped.report.filter((e) => e.blocking).map((e) => `${e.path} "${e.requestedName}": ${e.status}. ${e.reason ?? e.note ?? ""}`.trim()),
    notes: mapped.notes.map(plain),
    file: {
      exampleOnly: intent.exampleOnly === undefined ? { value: null, ...empty("The file does not have this flag.") } : given(intent.exampleOnly, "This flag has no meaning for the tool."),
      schemaVersion: given(intent.schemaVersion, "The tool uses it only to check the format of the file."),
      gamePatch: (intent.gamePatch ?? null) === null ? { value: null, ...empty("The file gives no game patch.") } : given(intent.gamePatch!, "The tool uses the patch of the data snapshot. It does not use this value."),
    },
    acquisitionMode: given(intent.acquisitionMode, "The tool does not apply the acquisition mode."),
    character: {
      class: choice(h.class, "character.class.requestedName", () => waits(NO_CLASS_FILTER)),
      ascendancy: choice(h.ascendancy, "character.ascendancy.requestedName", () => waits(NO_CLASS_FILTER)),
    },
    weapon: choice(h.weapon, "weapon.requestedName", weaponState),
    offHand: h.offHand === undefined ? null : choice(h.offHand, "offHand.requestedName", () => {
      if (h.equipmentPair === null) return waits("Select a required main-hand weapon to apply this off-hand item.");
      if (h.equipmentPair.state === "conflict") return waits("Resolve the equipment conflict to apply this off-hand item.");
      return { ...USED, reason: h.equipmentPair.message };
    }),
    equipmentPair: h.equipmentPair,
    unarmed: { mode: h.unarmed.mode, keywordId: h.unarmed.keywordId, ...(h.unarmed.mode === "engine_select" ? empty("The tool selects.") : waits("The tool does not apply the Unarmed state.")) },
    mainSkill: {
      mode: main.mode,
      ...nameParts(main, "target.mainSkill.requestedName"),
      ...(intent.target.mainSkill.selection === undefined ? {} : { selection: intent.target.mainSkill.selection }),
      ...mainState(),
      sourceType: { value: sourceType, ...sourceState() },
      notLocked: main.mode === "must_use" && locked === undefined ? `The tool did not lock your main skill "${main.requestedName}". It does not replace it. Read the Main skill part.` : null,
    },
    likedSkills: listEntry(mapped.inspiration.skills.map((s, i): NameEntry => ({ ...nameParts(s, `inspirationSkills[${i}].requestedName`), ...(intent.inspirationSkills[i]?.selection === undefined ? {} : { selection: intent.inspirationSkills[i].selection }), ...(nameProblem(s) ?? waits("The tool does not apply the inspiration skills.")) }))),
    requiredSkills: listEntry(mapped.hard.requiredSkills.map((s, i): NameEntry => ({ ...nameParts(s, `requiredSkills[${i}].requestedName`), ...(intent.requiredSkills?.[i]?.selection === undefined ? {} : { selection: intent.requiredSkills[i].selection }), ...(nameProblem(s) ?? waits("The tool records this required skill but does not apply it to ranking.")) }))),
    hardRequirements: listEntry(requirements),
    exclusions: listEntry(exclusions),
    preferences: listEntry(preferences),
    defences: {
      main: defence(intent.defences?.main, "The tool selects."),
      second: defence(intent.defences?.second, "You selected no second defence."),
    },
    lockedPassives: (intent.lockedPassives ?? []).length === 0 ? { value: [], ...empty("The list is empty.") } : given(intent.lockedPassives!, "The skill list does not use the locked passives. The passive tree uses them."),
    playstyle: {
      manualCombatActionLimit: h.manualCombatActionLimit === null ? { value: null, ...empty("The file gives no limit.") } : given(h.manualCombatActionLimit, "The tool does not apply the manual combat action limit."),
      preferSimpleRotation: playstyle(intent.playstyle.preferSimpleRotation),
      clearFocus: playstyle(intent.playstyle.clearFocus),
      bossFocus: playstyle(intent.playstyle.bossFocus),
      defensivePreference: playstyle(intent.playstyle.defensivePreference),
    },
    campaign: {
      scope: campaign(intent.campaign.scope),
      generateMilestones: campaign(intent.campaign.generateMilestones),
      allowTemporaryBridgeSetup: campaign(intent.campaign.allowTemporaryBridgeSetup),
    },
    playerDescription: { value: intent.playerDescription, ...(intent.playerDescription.trim() === "" ? empty("The text is empty.") : waits("The tool never reads this text.")) },
  };
  assertComplete(intent, bp);
  return bp;
}

// ---- Entries and the check that no input field is lost ----

/** One input field of the blueprint, for the text output and for the check. */
export interface FlatEntry extends Stated {
  /** The input paths that this entry holds. */
  paths: string[];
  section: string;
  label: string;
  /** The value in words. */
  text: string;
}

const MODE_WORDS: Readonly<Record<IntentMode, string>> = { must_use: "must use", must_not_use: "must not use", engine_select: "the tool selects" };
/** The mapper text calls itself "the mapper". The player knows one actor: the tool. */
const plain = (text: string): string => text.replaceAll("The mapper", "The tool").replaceAll("the mapper", "the tool");
const words = (v: unknown): string => (v === null ? "(empty)" : v === true ? "yes" : v === false ? "no" : Array.isArray(v) ? v.join(", ") : String(v));

/** What the tool found for a name. */
function found(e: NameEntry): string {
  if (e.status === "resolved") {
    const unconfirmed = e.evidenceLevel === "unconfirmed-datamine" ? ` (unconfirmed match: rule ${e.rule}, unconfirmed datamine)` : "";
    return ` -> ${e.resolvedName} [ID ${e.resolvedId}]${unconfirmed}`;
  }
  return e.candidates.length > 0 ? ` -> candidates: ${e.candidates.join(", ")}` : "";
}

export function listEntries(bp: Blueprint): FlatEntry[] {
  const out: FlatEntry[] = [];
  const add = (section: string, label: string, paths: string[], s: Stated, text: string): void => {
    out.push({ section, label, paths, state: s.state, reason: s.reason, text });
  };
  const field = (section: string, label: string, path: string, f: Field<unknown>): void => add(section, label, [path], f, words(f.value));
  const choice = (section: string, label: string, path: string, e: ChoiceEntry): void =>
    add(section, label, [`${path}.mode`, `${path}.requestedName`, `${path}.resolvedId`], e, e.requestedName === null ? MODE_WORDS[e.mode] : `"${e.requestedName}" (${MODE_WORDS[e.mode]})${found(e)}`);

  field("File", "Example file flag", "exampleOnly", bp.file.exampleOnly);
  field("File", "File format version", "schemaVersion", bp.file.schemaVersion);
  field("File", "Game patch", "gamePatch", bp.file.gamePatch);
  field("File", "Acquisition mode", "acquisitionMode", bp.acquisitionMode);

  choice("Character", "Class", "character.class", bp.character.class);
  choice("Character", "Ascendancy", "character.ascendancy", bp.character.ascendancy);
  choice("Character", "Weapon", "weapon", bp.weapon);
  if (bp.offHand === null) {
    add("Character", "Off-hand", ["offHand.mode", "offHand.requestedName", "offHand.resolvedId"], empty("The file gives no off-hand choice."), "(empty)");
  } else {
    choice("Character", "Off-hand", "offHand", bp.offHand);
  }
  add("Character", "Unarmed", ["unarmed.mode"], bp.unarmed, MODE_WORDS[bp.unarmed.mode]);

  const m = bp.mainSkill;
  add("Main skill", "Main skill", ["target.mainSkill.mode", "target.mainSkill.requestedName", "target.mainSkill.resolvedId", "target.mainSkill.selection.recordId", "target.mainSkill.selection.snapshotId"], m, m.requestedName === null ? MODE_WORDS[m.mode] : `"${m.requestedName}" (${MODE_WORDS[m.mode]})${found(m)}`);
  field("Main skill", "Source type", "target.mainSkill.sourceType", m.sourceType);

  const liked = "Inspiration skills (the skills that you like)";
  if (bp.likedSkills.items.length === 0) add(liked, "Skills", ["inspirationSkills"], bp.likedSkills, "(empty)");
  bp.likedSkills.items.forEach((e, i) => add(liked, `${i + 1}. Skill`, [`inspirationSkills[${i}].requestedName`, `inspirationSkills[${i}].resolvedId`, `inspirationSkills[${i}].selection.recordId`, `inspirationSkills[${i}].selection.snapshotId`], e, `"${e.requestedName}"${found(e)}`));

  if (bp.requiredSkills.items.length === 0) add("Required skills", "Skills", ["requiredSkills"], bp.requiredSkills, "(empty)");
  bp.requiredSkills.items.forEach((e, i) => add("Required skills", `${i + 1}. Skill`, [`requiredSkills[${i}].requestedName`, `requiredSkills[${i}].resolvedId`, `requiredSkills[${i}].selection.recordId`, `requiredSkills[${i}].selection.snapshotId`], e, `"${e.requestedName}"${found(e)}`));

  const ruleList = (section: string, path: string, list: ListEntry<RuleEntry>): void => {
    if (list.items.length === 0) add(section, "Mechanics", [path], list, "(empty)");
    list.items.forEach((e, i) => {
      const p = `${path}[${i}]`;
      add(section, `${i + 1}. Mechanic`, [`${p}.requestedMechanic`, `${p}.resolvedMechanicId`], e, `"${e.requestedName}"${found(e)}${e.target.tagIds.length > 0 ? `, tags ${e.target.tagIds.join(", ")}` : ""}`);
      add(section, "   Scope", [`${p}.scope`], e.scope, `${words(e.scope.value)}${e.scope.note === null ? "" : `. ${e.scope.note}`}`);
      field(section, "   Match by meaning, not only by name", `${p}.semanticMatchRequired`, e.semanticMatchRequired);
    });
  };
  ruleList("Hard requirements (the build must have)", "hardRequirements", bp.hardRequirements);
  ruleList("Exclusions (the build must not have)", "exclusions", bp.exclusions);

  const prefs = "Preferences";
  if (bp.preferences.items.length === 0) add(prefs, "Mechanics", ["preferences"], bp.preferences, "(empty)");
  bp.preferences.items.forEach((e, i) => {
    const p = `preferences[${i}]`;
    const ids = `${e.keywordId === null ? "" : `, keyword ${e.keywordId}`}${e.tagIds.length > 0 ? `, tags ${e.tagIds.join(", ")}` : ""}`;
    const match = e.match === "text" ? ", scores by skill text" : e.match === "effect" ? ", scores by skill effect" : e.match === "causes" ? ", scores the skills that can cause it or use it" : e.match === "build" ? ", scores by build tag" : "";
    add(prefs, `${i + 1}. Mechanic`, [`${p}.mechanic`, `${p}.weight`, `${p}.resolvedMechanicId`], e, `"${e.requestedName}" (${e.level}, ${e.points} ${e.points === 1 ? "point" : "points"})${found(e)}${ids}${match}`);
  });

  field("Defences", "Main defence", "defences.main", bp.defences.main);
  field("Defences", "Second defence", "defences.second", bp.defences.second);
  add("Passive tree", "Locked passives", ["lockedPassives"], bp.lockedPassives, bp.lockedPassives.value.length === 0 ? "(empty)" : words(bp.lockedPassives.value));

  const s = bp.playstyle;
  field("Playstyle", "Maximum manual combat actions", "playstyle.manualCombatActionLimit", s.manualCombatActionLimit);
  field("Playstyle", "Prefer a simple rotation", "playstyle.preferSimpleRotation", s.preferSimpleRotation);
  field("Playstyle", "Clear focus", "playstyle.clearFocus", s.clearFocus);
  field("Playstyle", "Boss focus", "playstyle.bossFocus", s.bossFocus);
  field("Playstyle", "Defensive preference", "playstyle.defensivePreference", s.defensivePreference);

  field("Campaign", "Campaign scope", "campaign.scope", bp.campaign.scope);
  field("Campaign", "Make milestones", "campaign.generateMilestones", bp.campaign.generateMilestones);
  field("Campaign", "Allow a temporary Bridge Setup", "campaign.allowTemporaryBridgeSetup", bp.campaign.allowTemporaryBridgeSetup);

  const d = bp.playerDescription;
  add("Your description", "Text", ["playerDescription"], d, d.value === "" ? "(empty)" : d.value.split(/\r?\n/).join("\n      "));
  return out;
}

/**
 * The input paths that the schema defines for this Build Intent. An optional field counts also when it is absent.
 * A list with objects gives one path for each field of each item. An empty list gives the path of the list.
 */
export function inputPaths(schema: z.ZodType, value: unknown, path = ""): string[] {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return inputPaths(schema.unwrap() as z.ZodType, value, path);
  if (schema instanceof z.ZodObject) {
    const o = (value ?? {}) as Record<string, unknown>;
    return Object.entries(schema.shape as Record<string, z.ZodType>).flatMap(([k, v]) => inputPaths(v, o[k], path === "" ? k : `${path}.${k}`));
  }
  if (schema instanceof z.ZodArray && schema.element instanceof z.ZodObject) {
    const items = (value ?? []) as unknown[];
    return items.length === 0 ? [path] : items.flatMap((x, i) => inputPaths(schema.element as z.ZodType, x, `${path}[${i}]`));
  }
  return [path];
}

/** Stop when an input field has no entry. This check stops a bug from dropping a value without a report. */
export function assertComplete(intent: BuildIntent, bp: Blueprint, schema: z.ZodType = buildIntentSchema): void {
  const held = new Set(listEntries(bp).flatMap((e) => e.paths));
  const lost = inputPaths(schema, intent).filter((p) => !held.has(p));
  if (lost.length > 0) throw new Error(`Internal error: the blueprint has no entry for ${lost.join(", ")}.`);
}

// ---- Output ----

/** Stable JSON text. The code builds each object with a fixed key order. It leaves out the texts that only the ranking shows. */
export function serializeBlueprint(bp: Blueprint): string {
  const skip = (key: string, value: unknown): unknown => {
    if (key === "mapReason" || key === "matchReason") return undefined;
    if (key === "target") {
      const t = value as Target;
      return { keywordId: t.keywordId, tagIds: t.tagIds };
    }
    return value;
  };
  return JSON.stringify(bp, skip, 2) + "\n";
}

export function formatBlueprint(bp: Blueprint): string {
  const out = [
    `Build input blueprint ${bp.blueprintSchemaVersion}. Snapshot ${bp.snapshot.snapshotId}${bp.snapshot.hasUnverifiedPatch ? " (UNVERIFIED PATCH)" : ""}.`,
    "Each line shows what you entered, then its state:",
    "  [used]            It changes the skill list now.",
    "  [not used yet]    The tool keeps it. It picks, removes and scores no skill now.",
    "  [not recognised]  The tool does not know the name, or more than one thing fits.",
    "  [not given]       You left it empty.",
    ...bp.blocking.map((b) => `BLOCKING: ${plain(b)}`),
    ...(bp.mainSkill.notLocked === null ? [] : [`BLOCKING: ${bp.mainSkill.notLocked}`]),
    ...bp.notes.map((n) => `Note: ${n}`),
  ];
  let section = "";
  for (const e of listEntries(bp)) {
    if (e.section !== section) {
      section = e.section;
      out.push("", `${section}:`);
    }
    out.push(`  ${e.label}: ${e.text} [${e.state}]`);
    // An empty field needs no explanation.
    if (e.reason !== null && e.state !== "not given") out.push(`      ${e.reason}`);
  }
  return out.join("\n") + "\n";
}
