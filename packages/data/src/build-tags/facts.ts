// The build tags of each skill and each support, with the source of each one (D-126, docs/data/BUILD_TAGS.md).
// This file has only the 15 names that the source data does not have as a tag or a keyword. The tags, the keywords, the effects and the ailments
// keep their own modules (blueprint/rules.ts, tags/decisions.ts, objects/skill-effects.ts, mechanics/ailments.ts). record-tags.ts shows all of them together.
// Everything here is a pure function of the data. rank/load-tool-data.ts reads the files and calls it for the skills.

import type { GrantedSkill } from "../objects/schemas.js";
import { statValues, type RawSkillEntry } from "../mechanics/ailments.js";
import { splitMentions } from "../rank/mentions.js";
import type { BuildTagId } from "./definitions.js";
import type { SpeedEntry, ReviewedEntry } from "./reviewed.js";
import { EXPLODE_ENTRIES } from "./reviewed-explode.js";
import { GROWS_ENTRIES } from "./reviewed-grows.js";
import { MOVE_ENTRIES } from "./reviewed-moves.js";
import { SPEED_ENTRIES } from "./reviewed-speed.js";
import { SPEED_TYPES, SPEED_WORDS, plainTexts, recordTexts, type SkillEntries, type TagRecord } from "./texts.js";

export const REVIEWED_ENTRIES: readonly ReviewedEntry[] = [...MOVE_ENTRIES, ...EXPLODE_ENTRIES, ...GROWS_ENTRIES];

/** "stat" and "type" are values of the game data. "text" is a word that a rule reads. "reviewed text" is a decision by hand from the game text.
 * "hidden stat" is a decision by hand from a stat that the game shows no text for. */
export type BuildTagSource = "stat" | "type" | "text" | "reviewed text" | "hidden stat";

/** Where a build tag comes from, for the player: a value of the game data (a stat or a type), or the skill text. */
export type BuildMatchSource = "data" | "text";

export interface BuildTagFact {
  /** "not known": the data does not settle it. It gives no match, and a "Never use" gives a warning. */
  answer: "yes" | "not known";
  source: BuildTagSource;
  /** The stat with its value, the type, or the game text. */
  from: string;
}

export type RecordBuildTags = ReadonlyMap<BuildTagId, BuildTagFact>;
/** Record ID to its build tags. A record with none has no entry. */
export type BuildTags = ReadonlyMap<string, RecordBuildTags>;

type RawPart = RawSkillEntry & { static?: { attack_speed_multiplier?: number }; per_level?: Record<string, { attack_speed_multiplier?: number }> };

const entryOf = (entries: SkillEntries, id: string): RawPart => (entries[id] ?? {}) as RawPart;
const typesOf = (part: GrantedSkill): readonly string[] => part.activeSkillTypes ?? [];

const STATS = [["base_melee_dash_range", "build:dash"], ["blink_travel_distance", "build:teleport"]] as const;
const CHARGES = ["Power", "Frenzy", "Endurance"] as const;
type Charge = (typeof CHARGES)[number];
const chargeTag = (charge: Charge): BuildTagId => `build:${charge.toLowerCase() as Lowercase<Charge>}-charge`;
const TYPES: readonly (readonly [string, BuildTagId])[] = [
  ["Jumping", "build:leap"],
  ["Cooldown", "build:cooldown"],
  ...CHARGES.map((charge) => [`SkillConsumes${charge}ChargesOnUse`, chargeTag(charge)] as const),
];

/** A mark of the keyword Charges, and the word before it: "Power [Charges|Charge]" also names the Power Charge. */
const CHARGE_MARK = /(?:\b(Power|Frenzy|Endurance)\s+)?\[Charges\|([^\]]*)\]/g;

const MARK_KEY = "NamedCharges";

/** The charges that a text names. A negative mention ("You cannot gain Power Charges") does not count. */
export function chargesOf(text: string): Charge[] {
  // splitMentions gives only the key of a mark, so the names of the charges go into the key. A key has only letters.
  const { other } = splitMentions(text.replace(CHARGE_MARK, (_mark, before: string | undefined, shown: string) => `[${MARK_KEY}${CHARGES.filter((charge) => charge === before || shown.includes(charge)).join("")}]`));
  const named = other.filter((key) => key.startsWith(MARK_KEY));
  return CHARGES.filter((charge) => named.some((key) => key.includes(charge)));
}

/** The attack speed value of your own attack parts. A part that a Totem or a different creature uses ("UsedByProxy") is not your attack. */
export function speedParts(record: TagRecord, entries: SkillEntries): { part: string; value: number; words: string[] }[] {
  return record.grantedSkills.flatMap((part) => {
    const types = typesOf(part);
    const entry = entryOf(entries, part.id);
    if (!types.includes("Attack") || types.includes("UsedByProxy")) return [];
    const values = [entry.static?.attack_speed_multiplier, ...Object.values(entry.per_level ?? {}).map((level) => level.attack_speed_multiplier)].filter((value) => value !== undefined && value !== 0) as number[];
    if (values.length === 0) return [];
    if (new Set(values.map(Math.sign)).size > 1) throw new Error(`Source data is not valid: the attack speed of ${part.id} is faster and slower.`);
    // The signs that this part needs a decision by a person.
    const words = [
      ...SPEED_TYPES.filter((type) => types.includes(type)).map((type) => `type ${type}`),
      ...((part.description ?? "") === "" ? ["no description"] : []),
      ...plainTexts({ ...record, supportText: null, grantedSkills: [part] }, entries).flatMap((text) => text.split(/(?<=\.)\s+/)).filter((text) => SPEED_WORDS.test(text)),
    ];
    return [{ part: part.id, value: values[0]!, words }];
  });
}

/** The build tags that need no reviewed list: a stat, a type or the shown text of a charge. */
export function sureTags(record: TagRecord, entries: SkillEntries): Map<BuildTagId, BuildTagFact> {
  const out = new Map<BuildTagId, BuildTagFact>();
  const put = (id: BuildTagId, source: BuildTagSource, from: string): void => {
    if (!out.has(id)) out.set(id, { answer: "yes", source, from });
  };
  for (const part of record.grantedSkills) {
    for (const statSet of entryOf(entries, part.id).stat_sets ?? []) {
      const values = statValues(statSet);
      for (const [stat, id] of STATS) if ((values.get(stat) ?? 0) > 0) put(id, "stat", `${stat} ${values.get(stat)}`);
    }
    for (const [type, id] of TYPES) if (typesOf(part).includes(type)) put(id, "type", type);
  }
  const { descriptions, stats } = recordTexts(record, entries);
  for (const text of [...descriptions, ...stats]) for (const charge of chargesOf(text)) put(chargeTag(charge), "text", plainTexts({ ...record, grantedSkills: [], supportText: text }, entries)[0]!);
  return out;
}

const SPEED_TAG = { faster: "build:faster-than-weapon", slower: "build:slower-than-weapon" } as const;

/** The build tags of each record. The lists have defaults, so a test can give its own. */
export function buildTagsFromData(entries: SkillEntries, records: readonly TagRecord[], lists: { reviewed?: readonly ReviewedEntry[]; speed?: readonly SpeedEntry[] } = {}): BuildTags {
  const reviewed = new Map<string, ReviewedEntry[]>();
  for (const entry of lists.reviewed ?? REVIEWED_ENTRIES) reviewed.set(entry.recordId, [...(reviewed.get(entry.recordId) ?? []), entry]);
  const speed = new Map((lists.speed ?? SPEED_ENTRIES).map((entry) => [`${entry.recordId} ${entry.part}`, entry]));
  const all = new Map<string, RecordBuildTags>();
  for (const record of records) {
    const tags = sureTags(record, entries);
    const unknown = new Map<BuildTagId, BuildTagFact>();
    for (const { part, value } of speedParts(record, entries)) {
      const entry = speed.get(`${record.id} ${part}`);
      const from = `attack_speed_multiplier ${value}`;
      if (entry?.decision === "not known") for (const id of Object.values(SPEED_TAG)) unknown.set(id, { answer: "not known", source: "stat", from });
      else if (entry?.decision !== "no") tags.set(value > 0 ? SPEED_TAG.faster : SPEED_TAG.slower, { answer: "yes", source: "stat", from });
    }
    for (const { tagId, decision, text, stats } of reviewed.get(record.id) ?? []) {
      const from = text === "" ? { source: "hidden stat" as const, from: (stats ?? []).map(({ id, value }) => `${id} ${value}`).join(", ") } : { source: "reviewed text" as const, from: text };
      if (decision === "not known") unknown.set(tagId, { answer: "not known", ...from });
      else if (decision === "yes" && !tags.has(tagId)) tags.set(tagId, { answer: "yes", ...from });
    }
    for (const [id, fact] of unknown) if (!tags.has(id)) tags.set(id, fact);
    if (tags.size > 0) all.set(record.id, tags);
  }
  return all;
}
