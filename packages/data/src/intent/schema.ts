// Build Intent schema. Hard requirements, weighted preferences and inspiration stay in separate fields.
// Weights are named levels. They are never numbers.

import { z } from "zod";

/** Version of the Build Intent schema. Change it when a field or a rule changes. */
export const INTENT_SCHEMA_VERSION = "4.2b.1";
const LEGACY_INTENT_SCHEMA_VERSION = "2b.1";
/** The version that added requiredSkills and the source selection of additional skills. */
export const ADDITIONAL_SKILLS_VERSION = "3b.1";
/** The version that added the source selection of the main skill and the skill gem as the default for a plain name. */
export const MAIN_SKILL_SOURCE_VERSION = "4.1c.1";
/** The version that added the defences and the locked passives. */
export const PASSIVE_TREE_VERSION = "4.2b.1";
/** The supported versions. The oldest version is first. */
export const INTENT_SCHEMA_VERSIONS = [LEGACY_INTENT_SCHEMA_VERSION, "2g.1", ADDITIONAL_SKILLS_VERSION, MAIN_SKILL_SOURCE_VERSION, INTENT_SCHEMA_VERSION] as const;
export type IntentSchemaVersion = (typeof INTENT_SCHEMA_VERSIONS)[number];

/** Compare a rule with the version that added it, not with the current version. Then a new version does not change an old input. */
export const intentVersionHas = (version: IntentSchemaVersion, since: IntentSchemaVersion): boolean =>
  INTENT_SCHEMA_VERSIONS.indexOf(version) >= INTENT_SCHEMA_VERSIONS.indexOf(since);

/** must_use and must_not_use are hard requirements. engine_select means that the player gave no requirement. */
export const INTENT_MODES = ["must_use", "must_not_use", "engine_select"] as const;
export const WEIGHT_LEVELS = ["low", "medium", "high"] as const;
/** Where the main skill comes from (D-036). Only "gem" and "unspecified" can be checked in phase 2B. */
export const SOURCE_TYPES = ["gem", "unique", "ascendancy", "weapon", "passive_tree", "quest", "unspecified"] as const;
export const SCOPES = ["skills", "supports", "passives", "equipment", "jewels"] as const;
export const ACQUISITION_MODES = ["ssf", "trade"] as const;
export const DEFENSIVE_PREFERENCES = ["offensive", "balanced", "defensive"] as const;
/** start_to_endgame runs from Act 1 to red maps. endgame_only runs from white maps to red maps, for a player who keeps a character (D-041). The code only accepts the value. It does not model stages. */
export const CAMPAIGN_SCOPES = ["start_to_endgame", "endgame_only"] as const;

export const MAIN_DEFENCES = ["Armour", "Evasion", "Energy Shield"] as const;
export const SECOND_DEFENCES = [...MAIN_DEFENCES, "Block", "Deflect"] as const;
export type MainDefence = (typeof MAIN_DEFENCES)[number];
export type SecondDefence = (typeof SECOND_DEFENCES)[number];

export type IntentMode = (typeof INTENT_MODES)[number];
export type WeightLevel = (typeof WEIGHT_LEVELS)[number];
export type SourceType = (typeof SOURCE_TYPES)[number];

/** A name that the player typed or picked. It must have a visible character. */
const name = z.string().regex(/\S/, "The name is blank.");
/** The input never holds a resolved ID. The mapper resolves names. A value here would hide a guess. */
const noResolvedId = z.null().optional();

const choice = z.strictObject({
  mode: z.enum(INTENT_MODES),
  requestedName: name.nullable(),
  resolvedId: noResolvedId,
});

const offHand = choice.extend({ mode: z.enum(["must_use", "engine_select"]) });

/** The record that the player selected for a skill name, and the snapshot that holds it. */
const selection = z.strictObject({ recordId: name, snapshotId: name });

const mainSkill = z.strictObject({
  /** A main skill is a hard requirement or free. It cannot be must_not_use. */
  mode: z.enum(["must_use", "engine_select"]),
  requestedName: name.nullable(),
  /** An absent source type means "unspecified". */
  sourceType: z.enum(SOURCE_TYPES).optional(),
  resolvedId: noResolvedId,
  selection: selection.optional(),
});

/** The Unarmed state (D-038). The keyword Unarmed defines it: no equipped Martial or Caster Weapon. */
const unarmed = z.strictObject({ mode: z.enum(INTENT_MODES) });

const mechanicRule = z.strictObject({
  requestedMechanic: name,
  resolvedMechanicId: noResolvedId,
  scope: z.array(z.enum(SCOPES)).min(1),
  semanticMatchRequired: z.boolean(),
});

const preference = z.strictObject({
  mechanic: name,
  weight: z.enum(WEIGHT_LEVELS),
  resolvedMechanicId: noResolvedId,
});

const inspirationSkill = z.strictObject({
  requestedName: name,
  resolvedId: noResolvedId,
  selection: selection.optional(),
});

export const buildIntentSchema = z.strictObject({
  /** The example file has this flag. It has no meaning for the engine. */
  exampleOnly: z.boolean().optional(),
  schemaVersion: z.literal([...INTENT_SCHEMA_VERSIONS]),
  gamePatch: z.string().nullable().optional(),
  acquisitionMode: z.enum(ACQUISITION_MODES),
  character: z.strictObject({ class: choice, ascendancy: choice }),
  weapon: choice,
  offHand: offHand.optional(),
  unarmed,
  target: z.strictObject({ mainSkill }),
  inspirationSkills: z.array(inspirationSkill),
  requiredSkills: z.array(inspirationSkill).optional(),
  /** Hard requirement: a mechanic that the build must have. */
  hardRequirements: z.array(mechanicRule),
  /** Hard requirement: a mechanic that the build must not have. */
  exclusions: z.array(mechanicRule),
  preferences: z.array(preference),
  /** What the player prefers as a defence (D-099). It is not a rule. main null: the engine decides. second null: no second defence. */
  defences: z.strictObject({ main: z.enum(MAIN_DEFENCES).nullable(), second: z.enum(SECOND_DEFENCES).nullable() }).optional(),
  /** Hard requirement: the notables and keystones that the player locked (D-137). Each number is the ID of the node itself on the official tree, and not of its place: a class can have a different node at the same place. */
  lockedPassives: z.array(z.number().int().min(0)).optional(),
  playstyle: z.strictObject({
    /** Hard constraint. The maximum of recurring, manually used combat actions. null means the player gave no limit. */
    manualCombatActionLimit: z.number().int().min(0).nullable(),
    preferSimpleRotation: z.boolean(),
    clearFocus: z.enum(WEIGHT_LEVELS),
    bossFocus: z.enum(WEIGHT_LEVELS),
    defensivePreference: z.enum(DEFENSIVE_PREFERENCES),
  }),
  campaign: z.strictObject({
    scope: z.enum(CAMPAIGN_SCOPES),
    generateMilestones: z.boolean(),
    allowTemporaryBridgeSetup: z.boolean(),
  }),
  /** The blueprint displays this text. It has no effect on skill ranking. */
  playerDescription: z.string(),
});
export type BuildIntent = z.infer<typeof buildIntentSchema>;

export const INTENT_ERROR_CODES = [
  "missing_field",
  "unknown_key",
  "invalid_type",
  "invalid_value",
  "invalid_format",
  "out_of_range",
  "schema_version",
  "missing_name",
  "name_not_allowed",
  "mechanic_conflict",
  "duplicate_mechanic",
  "duplicate_defence",
  "duplicate_passive",
] as const;
export type IntentErrorCode = (typeof INTENT_ERROR_CODES)[number];

export interface IntentError {
  /** The field path, for example "character.class.mode". */
  path: string;
  code: IntentErrorCode;
  message: string;
}

export type ParseIntentResult = { ok: true; intent: BuildIntent } | { ok: false; errors: IntentError[] };

function pathText(p: readonly PropertyKey[]): string {
  let s = "";
  for (const x of p) s += typeof x === "number" ? `[${x}]` : (s === "" ? "" : ".") + String(x);
  return s;
}

function valueAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let cur: unknown = root;
  for (const k of path) {
    if (typeof cur !== "object" || cur === null) return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[k];
  }
  return cur;
}

function structuralErrors(input: unknown, issues: readonly z.core.$ZodIssue[]): IntentError[] {
  const out: IntentError[] = [];
  for (const i of issues) {
    if (i.code === "unrecognized_keys") {
      for (const k of i.keys) out.push({ path: pathText([...i.path, k]), code: "unknown_key", message: `The field "${k}" is not part of schema ${INTENT_SCHEMA_VERSION}.` });
      continue;
    }
    const path = pathText(i.path);
    if (valueAt(input, i.path) === undefined && i.path.length > 0) {
      out.push({ path, code: "missing_field", message: "The field is missing." });
    } else if (i.code === "invalid_type") {
      out.push({ path, code: "invalid_type", message: `Wrong type. Expected ${i.expected}.` });
    } else if (i.path.length === 1 && i.path[0] === "schemaVersion") {
      out.push({ path, code: "schema_version", message: `Supported schema versions are ${INTENT_SCHEMA_VERSIONS.slice(0, -1).map((v) => `"${v}"`).join(", ")} and "${INTENT_SCHEMA_VERSION}".` });
    } else if (i.code === "invalid_value") {
      out.push({ path, code: "invalid_value", message: `The value is not allowed. Allowed: ${i.values.map((v) => JSON.stringify(v)).join(", ")}.` });
    } else if (i.code === "too_small" || i.code === "too_big") {
      out.push({ path, code: "out_of_range", message: i.message });
    } else if (i.code === "invalid_format") {
      out.push({ path, code: "invalid_format", message: i.message });
    } else {
      out.push({ path, code: "invalid_value", message: i.message });
    }
  }
  return out;
}

/** Rules that one field cannot show alone. They run only after the structure is right. */
function semanticErrors(intent: BuildIntent): IntentError[] {
  const out: IntentError[] = [];
  const checkName = (path: string, mode: IntentMode, requestedName: string | null): void => {
    if (mode !== "engine_select" && requestedName === null) {
      out.push({ path: `${path}.requestedName`, code: "missing_name", message: `Mode ${mode} needs a requested name.` });
    }
    if (mode === "engine_select" && requestedName !== null) {
      out.push({ path: `${path}.requestedName`, code: "name_not_allowed", message: "Mode engine_select must have a null requested name." });
    }
  };
  checkName("character.class", intent.character.class.mode, intent.character.class.requestedName);
  checkName("character.ascendancy", intent.character.ascendancy.mode, intent.character.ascendancy.requestedName);
  checkName("weapon", intent.weapon.mode, intent.weapon.requestedName);
  if (intent.offHand !== undefined) {
    checkName("offHand", intent.offHand.mode, intent.offHand.requestedName);
    if (intent.schemaVersion === LEGACY_INTENT_SCHEMA_VERSION) {
      out.push({ path: "schemaVersion", code: "schema_version", message: `An off-hand choice requires schema "${ADDITIONAL_SKILLS_VERSION}".` });
    }
  }
  checkName("target.mainSkill", intent.target.mainSkill.mode, intent.target.mainSkill.requestedName);
  const main = intent.target.mainSkill;
  if (main.selection !== undefined) {
    if (main.requestedName === null) out.push({ path: "target.mainSkill.selection", code: "name_not_allowed", message: "A main skill source selection needs a requested name." });
    if (!intentVersionHas(intent.schemaVersion, MAIN_SKILL_SOURCE_VERSION)) {
      out.push({ path: "schemaVersion", code: "schema_version", message: `Main skill source selection requires schema "${MAIN_SKILL_SOURCE_VERSION}".` });
    }
  }
  const hasAdditionalSkills = intentVersionHas(intent.schemaVersion, ADDITIONAL_SKILLS_VERSION);
  if (intent.requiredSkills !== undefined && !hasAdditionalSkills) {
    out.push({ path: "schemaVersion", code: "schema_version", message: `Additional required skills require schema "${ADDITIONAL_SKILLS_VERSION}".` });
  }
  if (!hasAdditionalSkills && intent.inspirationSkills.some((skill) => skill.selection !== undefined)) {
    out.push({ path: "schemaVersion", code: "schema_version", message: `Skill source selection requires schema "${ADDITIONAL_SKILLS_VERSION}".` });
  }
  if ((intent.defences !== undefined || intent.lockedPassives !== undefined) && !intentVersionHas(intent.schemaVersion, PASSIVE_TREE_VERSION)) {
    out.push({ path: "schemaVersion", code: "schema_version", message: `Defences and locked passives require schema "${PASSIVE_TREE_VERSION}".` });
  }
  if (intent.defences !== undefined && intent.defences.main !== null && intent.defences.main === intent.defences.second) {
    out.push({ path: "defences.second", code: "duplicate_defence", message: `${intent.defences.main} is also the main defence.` });
  }
  intent.lockedPassives?.forEach((id, idx, all) => {
    if (all.indexOf(id) !== idx) out.push({ path: `lockedPassives[${idx}]`, code: "duplicate_passive", message: `The passive ${id} is already at lockedPassives[${all.indexOf(id)}].` });
  });

  // One mechanic name must not sit in two lists. A name in the hard list and in the preference list would be a hidden downgrade.
  const seen = new Map<string, { list: string; path: string }>();
  const lists: [string, string, string[]][] = [
    ["hardRequirements", "requestedMechanic", intent.hardRequirements.map((x) => x.requestedMechanic)],
    ["exclusions", "requestedMechanic", intent.exclusions.map((x) => x.requestedMechanic)],
    ["preferences", "mechanic", intent.preferences.map((x) => x.mechanic)],
  ];
  for (const [list, field, names] of lists) {
    names.forEach((n, idx) => {
      const path = `${list}[${idx}].${field}`;
      const key = n.trim().toLowerCase();
      const prior = seen.get(key);
      if (prior === undefined) seen.set(key, { list, path });
      else if (prior.list === list) out.push({ path, code: "duplicate_mechanic", message: `The mechanic "${n}" is already at ${prior.path}.` });
      else out.push({ path, code: "mechanic_conflict", message: `The mechanic "${n}" is also in ${prior.list} at ${prior.path}. A mechanic goes in one list only.` });
    });
  }
  return out;
}

/** Check a value against a supported schema version. The result lists every error in a fixed order. */
export function parseBuildIntent(input: unknown): ParseIntentResult {
  const r = buildIntentSchema.safeParse(input);
  if (!r.success) return { ok: false, errors: structuralErrors(input, r.error.issues) };
  const errors = semanticErrors(r.data);
  return errors.length === 0 ? { ok: true, intent: r.data } : { ok: false, errors };
}
