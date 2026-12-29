// The input and the output of the Path of Building (PoB) adapter. A change of a format needs a new version number.

import { z } from "zod";

export const INPUT_VERSION = 1;

/** The enemy types of PoB that the trial uses. */
export const ENEMY_TYPES = ["None", "Boss"] as const;

export const setupInput = z.strictObject({
  version: z.literal(INPUT_VERSION),
  characterClass: z.string().min(1),
  characterLevel: z.int().min(1).max(100),
  /** One skill with its supports. The IDs are the record IDs of our pinned data. */
  skill: z.strictObject({ id: z.string().min(1), gemLevel: z.int().min(1).max(40), supports: z.array(z.string().min(1)) }),
  /** The ID of a weapon base. The weapon has normal rarity. null: no weapon. */
  weapon: z.string().min(1).nullable(),
  /** Extra modifier lines, for example the fixed rewards of the campaign. */
  modifierLines: z.array(z.string().min(1)),
  /** Percent, for example -10. It comes from the campaign state. */
  resistancePenalty: z.int(),
  enemy: z.strictObject({ type: z.enum(ENEMY_TYPES), level: z.int().min(1).max(100) }),
});
export type SetupInput = z.infer<typeof setupInput>;

export const OUTPUT_VERSION = 2;
/** A change of the calculation, the settings or the reviewed list needs a new number. */
export const ADAPTER_VERSION = 2;

/**
 * complete: no known effect is missing in the values. Only these results can be compared.
 * partial: one or more effects are missing, or it is not known if an effect is missing. leftOut names each one.
 * not_evaluated: PoB gave an error or no value, or the time limit was over.
 */
export type ResultState = "complete" | "partial" | "not_evaluated";

const DAMAGE_TYPE_NAMES = ["physical", "lightning", "cold", "fire", "chaos"] as const;
/** null: PoB gives no value. It is never zero. */
const value = z.number().nullable();
const range = z.strictObject({ min: z.number(), max: z.number() });
const resistances = z.partialRecord(z.enum(DAMAGE_TYPE_NAMES), z.number());
/** meaning: what the pinned text of the skill calls this length, for example "Orb radius". null: the skill has no text for it, so the meaning is not known. */
const area = z.strictObject({ metres: z.number(), meaning: z.string().nullable() }).nullable();

export const setupValues = z.strictObject({
  /** The damage of one hit for each type, before the defences of the enemy. A type with no entry deals no hit damage. null: PoB does not calculate the skill. */
  hit: z.partialRecord(z.enum(DAMAGE_TYPE_NAMES), range).nullable(),
  /** One hit with critical hits, after the defences of the enemy. */
  averageHit: value,
  /** Percent, without the chance to miss. */
  critChance: value,
  hitChance: value,
  /** Uses each second with no cooldown. */
  speed: value,
  /** Uses each second with the cooldown. */
  usesPerSecond: value,
  hitDps: value,
  damageOverTimeDps: value,
  igniteDps: value,
  /** Hits and all damage over time together. For a skill with Culling Strike, PoB makes this value higher. */
  allDps: value,
  manaCost: value,
  manaCostPerSecond: value,
  cooldown: value,
  duration: value,
  /** The two lengths for the area that a skill can have in the game data. Each one can be a radius or a width. */
  primaryArea: area,
  secondaryArea: area,
  projectiles: value,
  life: value,
  mana: value,
  manaRegen: value,
  energyShield: value,
  resistances,
  /** If a value is higher here than in resistances, the value in resistances is the cap. */
  resistancesBeforeCap: resistances,
  maximumHit: z.partialRecord(z.enum(DAMAGE_TYPE_NAMES), z.number()),
});
export type SetupValues = z.infer<typeof setupValues>;

const settingValue = z.union([z.string(), z.number(), z.boolean()]);

/** An effect that a person or a check has looked at. check: 1 stat map, 2 text, 3 support on and off, 4 the other parts and the text of the skill. */
const effect = z.strictObject({ check: z.int().min(1).max(4), source: z.string(), effect: z.string(), reason: z.string() });
export type Effect = z.infer<typeof effect>;

export const setupResult = z.strictObject({
  version: z.literal(OUTPUT_VERSION),
  input: setupInput,
  state: z.enum(["complete", "partial", "not_evaluated"]),
  /** null: the state is not_evaluated. */
  values: setupValues.nullable(),
  /** The error for not_evaluated. */
  problem: z.string().nullable(),
  /** The effects that are missing or not known. */
  leftOut: z.array(effect.extend({ answer: z.enum(["missing", "not known"]) })),
  /** The effects that PoB reports as not used, but that change none of our values or that PoB calculates in a different place. */
  accepted: z.array(effect.extend({ answer: z.enum(["no effect on our values", "calculated in a different place", "off"]), basis: z.string() })),
  assumptions: z.strictObject({
    general: z.array(z.string()),
    /** applies: PoB shows the setting for this setup. */
    settings: z.array(z.strictObject({ name: z.string(), value: settingValue, applies: z.boolean() })),
    /** The PoB settings for this setup that are off or have their first choice. */
    off: z.array(z.string()),
  }),
  versions: z.strictObject({
    adapter: z.literal(ADAPTER_VERSION),
    pobCommit: z.string(),
    pobVersion: z.string().nullable(),
    gameData: z.strictObject({ patch: z.string(), sources: z.record(z.string(), z.string()) }),
  }),
});
export type SetupResult = z.infer<typeof setupResult>;
