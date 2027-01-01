// Makes the content of the page file tree-effects.json (phase 4.2B): the reading of each text of the tree, and the facts that the match rule needs.
// The match rule (match.ts) has no file access, so a page and a command use the same rule with this content.
import { z } from "zod";
import { buildCampaign, loadCampaignSources } from "../campaign/campaign.js";
import { endOfAct } from "../campaign/state.js";
import { readSkillEntries } from "../mechanics/load.js";
import { loadSupports } from "../mechanics/load-supports.js";
import { statValues, type RawSkillEntry } from "../mechanics/ailments.js";
import { canBeObtained, type SupportRecord } from "../mechanics/supports.js";
import type { SkillObject } from "../objects/schemas.js";
import { weaponClassTable } from "../intent/weapon-check.js";
import type { loadToolData } from "../rank/load-tool-data.js";
import { partTypes, isSupportPart, shieldState, statedNeeds, weaponAnswer, type WeaponData } from "../rank/weapons.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { EFFECTS_VERSION } from "./effects-file.js";
import type { TreePoints } from "./locks.js";
import { readTexts, type LineReading, type PobCache } from "./read-effects.js";
import { reviewedFacts, textFacts } from "./reviewed-facts.js";
import type { TreeData } from "./schema.js";
import { STATES } from "./states.js";

const POB = "pob-data-poe2";
const REPOE = "repoe-poe2";
const UNIQUES = "pob-data/poe2/Uniques/";

/** What a skill must have in the off-hand. "mains": only with these main weapons. */
export interface OffHandNeed {
  mains?: readonly string[];
  /** "same": a second weapon of the same type. */
  item: "same" | "Shield" | "Targe" | "Buckler";
}

export interface EffectSkill {
  id: string;
  name: string;
  /** The attributes that the gem requires. */
  attributes: readonly string[];
  /**
   * The granted skills, with only the types and the stats that decide the damage types and the ailments.
   * "reviewed": the facts that no type of the game data gives, from a reviewed list of game texts or a rule for the text. "false": the text does not settle it.
   */
  parts: readonly { id: string; types: readonly string[]; minionTypes?: readonly string[]; reviewed?: Readonly<Record<string, boolean>>; sets: readonly { stats: Readonly<Record<string, number>>; multiplier?: true }[] }[];
  /** The weapon types that the skill cannot use. A weapon with an unknown answer is not in the list. */
  notWith: readonly string[];
  offHand: readonly OffHandNeed[];
  /** The additional quality effect at 20% quality. null: the data does not have it. */
  quality: readonly string[] | null;
}

/** The support without its numbers. canSupport does not read them. */
export type WaySupport = Omit<SupportRecord, "stats"> & {
  /** Why it is not known if a player can get it. */
  origin?: string;
};

export interface EffectsData {
  version: typeof EFFECTS_VERSION;
  sources: Readonly<Record<string, string>>;
  texts: Readonly<Record<string, LineReading>>;
  skills: Readonly<Record<string, EffectSkill>>;
  /** The supports of the table of states, by name. */
  supports: Readonly<Record<string, WaySupport>>;
  /** The unique items of the table of states: name to item class. */
  uniques: Readonly<Record<string, string>>;
  /** The points of a character at level 100, for the check of the locks. */
  points: TreePoints;
}

export interface UniqueItem {
  name: string;
  /** The item class of the base item, for example "Belt" or "One Hand Sword". */
  itemClass: string;
  /** The lines of the current version. */
  lines: readonly string[];
}

const uniqueFile = z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]);
const baseItems = z.record(z.string(), z.looseObject({ name: z.string(), item_class: z.string() }));

/**
 * One text of the unique list of Path of Building. null: no longer obtainable.
 * "{version:n}" and "{variant:n}" mark a line of some versions. The last version is the current one. The variant "Current" replaces older variants.
 */
export function readUnique(text: string): { name: string; base: string; lines: string[] } | null {
  if (/^Source: No longer obtainable/m.test(text)) return null;
  const all = text.split("\n");
  const names = (kind: string): string[] => all.flatMap((line) => (line.startsWith(`${kind}: `) ? [line.slice(kind.length + 2)] : []));
  const versions = names("Version");
  const variants = names("Variant");
  const current = variants.indexOf("Current") + 1;
  const applies = (line: string, kind: string, wanted: number): boolean => {
    const marks = new RegExp(`\\{${kind}:([\\d,]+)\\}`).exec(line)?.[1];
    return wanted === 0 || marks === undefined || marks.split(",").includes(String(wanted));
  };
  const lines = all.filter((line) => applies(line, "version", versions.length) && applies(line, "variant", current)).map((line) => line.replace(/\{[^}]*\}/g, "").trim());
  return { name: lines[0]!, base: lines[1]!, lines: lines.slice(2).filter((line) => line !== "" && !/^(?:Version|Variant): /.test(line)) };
}

/** The unique items that a player can get now. */
export function currentUniques(set: LoadedSnapshotSet): UniqueItem[] {
  const classes = new Map(Object.values(baseItems.parse(readSnapshotJson(set, REPOE, "data/base_items.json"))).map((item) => [item.name, item.item_class]));
  const files = set.sources.find(({ sourceId }) => sourceId === POB)!.manifest.files.map(({ path }) => path).filter((path) => path.startsWith(UNIQUES) && path.endsWith(".json") && !path.includes("/Special/"));
  return files.flatMap((path) => Object.values(uniqueFile.parse(readSnapshotJson(set, POB, path))).flatMap((text) => {
    const item = typeof text === "string" ? readUnique(text) : null;
    return item === null ? [] : [{ name: item.name, itemClass: classes.get(item.base) ?? "unknown", lines: item.lines }];
  }));
}

/** The stats that ailmentFacts reads. The list is wide on purpose. A test compares the facts of each skill with the facts of the full entry. */
const DAMAGE_STAT = /damage|gain|convert|added|_as_|random|element|ailment|freeze|shock|ignite|poison|bleed|chill/;

function partOf(skillId: string, id: string, entry: RawSkillEntry): EffectSkill["parts"][number] {
  const types = entry.active_skill?.types ?? [];
  const minionTypes = entry.active_skill?.minion_types ?? [];
  const sets = !types.includes("Hit") ? [] : (entry.stat_sets ?? []).map((statSet) => ({
    stats: Object.fromEntries([...statValues(statSet)].filter(([stat]) => DAMAGE_STAT.test(stat)).map(([stat, value]) => [stat, Number.isFinite(value) ? value : 0])),
    ...(Object.values(statSet.per_level ?? {}).some((level) => level.damage_multiplier !== undefined) ? { multiplier: true as const } : {}),
  }));
  const reviewed = { ...textFacts(entry), ...reviewedFacts(skillId, id) };
  return { id, types, ...(minionTypes.length === 0 ? {} : { minionTypes }), ...(Object.keys(reviewed).length === 0 ? {} : { reviewed }), sets };
}

const SHIELD_CHOICES = ["Shield", "Targe", "Buckler"] as const;

/** What the skill must have in the off-hand (decision 13, rule a). */
export function offHandNeeds(skill: SkillObject, data: WeaponData): OffHandNeed[] {
  const { pob, community } = statedNeeds(skill.id, data);
  const need = (pob ?? community)?.need;
  if (need?.kind === "shield") return SHIELD_CHOICES.filter((item) => shieldState(item, need.shields) === "usable").slice(0, 1).map((item) => ({ item }));
  if (partTypes(skill).some((types) => types.includes("DualWieldOnly"))) return [{ item: "same" }];
  if (need?.kind !== "weapons" || need.equipment === undefined) return [];
  const alone = new Set(need.equipment.filter(({ offHand }) => offHand === undefined).map(({ main }) => main));
  const mains = need.equipment.filter(({ main, offHand }) => !alone.has(main) && offHand?.includes(main) === true).map(({ main }) => main);
  return mains.length === 0 ? [] : [{ mains, item: "same" }];
}

/** The quality that the example of the additional effect uses. The numbers of the data are for 1000%. */
const QUALITY = 20;
const withoutMarks = (text: string): string => text.replace(/\[(?:[^\][|]*\|)?([^\][|]*)\]/g, "$1");

/** The texts of the additional quality effect (D-040). null: the source does not have the list, or the list is empty. */
export function additionalQuality({ quality }: Pick<SkillObject, "quality">): string[] | null {
  const texts = quality.statSets.flatMap(({ alternate }) => alternate ?? []).map(({ text, stats }) =>
    withoutMarks(text).replace(/\{([^}]+)\}/g, (_all, stat: string) => { const value = stats[stat]; return value === undefined ? "?" : String((value * QUALITY) / 1000); }));
  return texts.length === 0 ? null : [...new Set(texts)];
}

type ToolData = Pick<ReturnType<typeof loadToolData>, "objects" | "rules" | "offered">;
const ATTRIBUTES = [["Strength", "strength"], ["Dexterity", "dexterity"], ["Intelligence", "intelligence"]] as const;

/** The facts of each skill that the product offers. */
export function effectSkills(set: LoadedSnapshotSet, { objects, rules, offered }: ToolData): EffectSkill[] {
  const entries = readSkillEntries(set);
  const weapons: WeaponData = { requirements: rules.weaponRequirements, lists: rules.weaponLists, grants: rules.itemGrants, weaponTypeIds: new Set(objects.weaponTypes.map(({ id }) => id)), poe2db: rules.poe2dbRequirements, classes: weaponClassTable(objects).byId, grantOnly: rules.grantOnly };
  return objects.skills.filter((skill) => offered.refusal(skill) === null).map((skill) => ({
    id: skill.id,
    name: skill.displayName,
    attributes: ATTRIBUTES.flatMap(([name, key]) => ((skill.attributeRequirementPercent?.[key] ?? 0) > 0 ? [name] : [])),
    parts: skill.grantedSkills.flatMap(({ id }) => (entries[id] === undefined || isSupportPart(id) ? [] : [partOf(skill.id, id, entries[id])])),
    notWith: objects.weaponTypes.map(({ id }) => id).filter((id) => weaponAnswer(skill, id, weapons).state === "not-usable"),
    offHand: offHandNeeds(skill, weapons),
    quality: additionalQuality(skill),
  }));
}

/** "Grants Skill: X" is also about the Reservation if the skill X has one. */
function withReservation(texts: ReadonlyMap<string, LineReading>, skills: readonly EffectSkill[]): Record<string, LineReading> {
  const reserve = new Set(skills.filter(({ parts }) => parts.some(({ types }) => types.includes("HasReservation"))).map(({ name }) => `Grants Skill: ${name}`));
  return Object.fromEntries([...texts].map(([text, reading]) => [text, reserve.has(text) ? { ...reading, effects: reading.effects.map((effect) => ({ ...effect, about: [...(effect.about ?? []), "reservation" as const] })) } : reading]));
}

/** COMMUNITY EVIDENCE: the maximum of Path of Building and Maxroll (docs/research/CAMPAIGN_REWARDS_FACTS.md). */
const ASCENDANCY_POINTS = 8;

/** The points at level 100 with all rewards of the campaign. */
function pointsAtLevel100(set: LoadedSnapshotSet): TreePoints {
  const campaign = buildCampaign(loadCampaignSources(set));
  return { passive: endOfAct(campaign, campaign.acts.at(-1)!.act, { level: 100 }).passivePoints.total!, ascendancy: ASCENDANCY_POINTS };
}

export function loadEffects(set: LoadedSnapshotSet, tools: ToolData, tree: TreeData): EffectsData {
  const ways = Object.values(STATES).flatMap((state) => state.ways);
  const wanted = (kind: "support" | "unique"): string[] => [...new Set(ways.flatMap((way) => (way.kind === kind ? [way.name] : [])))].sort();
  const supports = loadSupports(set);
  const uniques = new Map(currentUniques(set).map((item) => [item.name, item.itemClass]));
  const found = <T>(kind: string, name: string, value: T | undefined): [string, T] => {
    if (value === undefined) throw new Error(`The table of states names the ${kind} "${name}", but a player cannot get it, or the data does not have it.`);
    return [name, value];
  };
  const supportOf = (name: string): WaySupport | undefined => {
    const record = supports.find((one) => one.name === name);
    if (record === undefined) return undefined;
    const obtain = canBeObtained(record);
    if (obtain.state === "no") return undefined;
    const { stats: _numbers, ...rest } = record;
    return { ...rest, texts: [], ...(obtain.state === "yes" ? {} : { origin: obtain.reason }) };
  };
  const skills = effectSkills(set, tools);
  return {
    version: EFFECTS_VERSION,
    sources: Object.fromEntries(set.sources.map(({ sourceId, commit }) => [sourceId, commit])),
    texts: withReservation(readTexts(tree, readSnapshotJson(set, POB, "pob-data/poe2/ModCache.json") as PobCache), skills),
    skills: Object.fromEntries(skills.map((skill) => [skill.id, skill])),
    supports: Object.fromEntries(wanted("support").map((name) => found("support", name, supportOf(name)))),
    uniques: Object.fromEntries(wanted("unique").map((name) => found("unique item", name, uniques.get(name)))),
    points: pointsAtLevel100(set),
  };
}
