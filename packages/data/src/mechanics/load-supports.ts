// Reads the pinned data for the support rules. The rules are in supports.ts, so other code can use them without this file.
// A field with a wrong form is an error. It never becomes an empty list or a "no".
import type { SkillObject } from "../objects/schemas.js";
import { withoutLinkMarks } from "../preview/browser.js";
import { isSupportPart } from "../rank/weapons.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { statValues, type RawSkillEntries } from "./ailments.js";
import { CATEGORY_DECISIONS, type CategoryDecision } from "./support-decisions.js";
import { typeStack, type Answer, type SupportRecord, type TypedSkill } from "./supports.js";

const GEMS = "data/skill_gems.json";
const SKILLS = "data/skills.json";
const POB_GEMS = "pob-data/poe2/Gems.json";
export const POB_SUPPORT_FILES: readonly string[] = ["sup_str", "sup_dex", "sup_int"].map((file) => `pob-data/poe2/Skills/${file}.json`);

/** The raw tables. A test can change them. */
export interface SupportTables {
  gems: Readonly<Record<string, unknown>>;
  skills: Readonly<Record<string, unknown>>;
  pobGems: Readonly<Record<string, unknown>>;
  /** The granted skill ID to the record in the skill files of Path of Building. These files are from before 1.0. */
  pobSkills: Readonly<Record<string, unknown>>;
}

type Row = Record<string, unknown>;
const fault = (where: string, what: string): never => {
  throw new Error(`Source data is not valid: ${where} ${what}`);
};
function row(value: unknown, where: string): Row {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Row) : fault(where, "is not an object");
}
function field<T>(from: Row, name: string, type: "string" | "number" | "boolean", where: string): T {
  const value = from[name];
  return typeof value === type && !Number.isNaN(value) ? (value as T) : fault(`${where}.${name}`, `is not a ${type}`);
}
/** null is an empty list in this data. A missing field is a fault. */
function words(from: Row, name: string, where: string): string[] {
  const value = from[name];
  if (value === null) return [];
  return Array.isArray(value) && value.every((word) => typeof word === "string") ? value : fault(`${where}.${name}`, "is not a list of text");
}
function expression(from: Row, name: string, where: string): string[] {
  const value = words(from, name, where);
  try {
    typeStack(value, new Set());
  } catch (error) {
    fault(`${where}.${name}`, `has a fault. ${(error as Error).message}`);
  }
  return value;
}

const plain = (text: string): string => withoutLinkMarks(text).replace(/\s+/g, " ").trim();

/** "Cannot Support ... Skills used by Minions", "Does not Support Skills used by Minions" and "Cannot Support the Skills of Minions". */
const NOT_FOR_MINIONS = /(?:Cannot|Does not) Support [^.]*?(?:used by Minions|the Skills of Minions)/i;
/** The three forms have the same meaning. "Cursing yourself" is a different rule. */
const ONLY_YOURSELF = /\byou (?:use|cast|use or Trigger) yourself\b/i;

/** Can the types of the Minions let the support in? The text of the support is above the mark of Path of Building. */
function minionAnswer(text: string, pob: unknown, partId: string): Answer {
  const excluded = NOT_FOR_MINIONS.exec(text);
  const source = `${GEMS}: support_text`;
  if (excluded) return { state: "no", label: "VERIFIED DATA", source, reason: `Its text says "${excluded[0]}".` };
  const yourself = ONLY_YOURSELF.exec(text);
  if (yourself) return { state: "no", label: "VERIFIED DATA", source, reason: `Its text says that it supports skills "${yourself[0]}". A Minion uses its own skills.` };
  const file = "Skills/sup_*.json of Path of Building";
  if (pob === undefined) return { state: "not known", label: "UNVERIFIED", source: file, reason: "Path of Building has no record of the support, and its text does not name Minions." };
  const mark = row(pob, partId)["ignoreMinionTypes"];
  if (mark !== undefined && typeof mark !== "boolean") fault(`${partId}.ignoreMinionTypes`, "is not a boolean");
  if (mark === true) return { state: "not known", label: "UNVERIFIED", source: file, reason: "Only a mark in the old files of Path of Building is against the Minions. The text of the support does not name them." };
  return { state: "yes", label: "COMMUNITY EVIDENCE", source: file, reason: "Path of Building has no mark against the Minions." };
}

/** The category names of each support. "null" for a support with no record. */
function pobCategories(pobGems: SupportTables["pobGems"]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [key, value] of Object.entries(pobGems)) {
    const gem = row(value, `${POB_GEMS}[${key}]`);
    if (gem["gemType"] !== "Support") continue;
    const id = field<string>(gem, "gameId", "string", `${POB_GEMS}[${key}]`);
    const family = gem["gemFamily"];
    if (family !== undefined && typeof family !== "string") fault(`${POB_GEMS}[${key}].gemFamily`, "is not text");
    const names = family === undefined ? [] : (family as string).split(",").map((name) => name.trim());
    if (names.includes("")) fault(`${POB_GEMS}[${key}].gemFamily`, "has an empty name");
    if (out.has(id)) fault(`${POB_GEMS}[${key}].gameId`, "is there two times");
    out.set(id, names);
  }
  return out;
}

/** A developer record or a "Coming Soon" record is not a support that a player can use. */
const isPlaceholder = (name: string): boolean => name.startsWith("[DNT") || name === "Coming Soon";

export function supportRecords({ gems, skills, pobGems, pobSkills }: SupportTables, decided: readonly CategoryDecision[] = CATEGORY_DECISIONS): SupportRecord[] {
  const categories = pobCategories(pobGems);
  return Object.entries(gems).flatMap(([id, value]): SupportRecord[] => {
    const where = `${GEMS}[${id}]`;
    const gem = row(value, where);
    if (gem["gem_type"] !== "support") return [];
    const name = field<string>(row(gem["base_item"], `${where}.base_item`), "display_name", "string", `${where}.base_item`);
    if (isPlaceholder(name)) return [];
    const parts = words(gem, "grants_skills", where).filter((partId) => skills[partId] !== undefined && row(skills[partId], `${SKILLS}[${partId}]`)["is_support"] === true);
    const [partId] = parts;
    if (partId === undefined || parts.length > 1) return fault(where, `has ${parts.length} support parts, not 1`);
    const at = `${SKILLS}[${partId}]`;
    const part = row(skills[partId], at);
    const rules = row(part["support_gem"], `${at}.support_gem`);
    const color = field<string>(gem, "color", "string", where);
    if (!["r", "g", "b", "w"].includes(color)) fault(`${where}.color`, `is "${color}"`);
    const weights = row(gem["requirement_weights"], `${where}.requirement_weights`);
    const weight = (attribute: string): number => field<number>(weights, attribute, "number", `${where}.requirement_weights`);
    const text = gem["support_text"] === null ? "" : plain(field<string>(gem, "support_text", "string", where));
    if (!Array.isArray(part["stat_sets"])) fault(`${at}.stat_sets`, "is not a list");
    const sets = part["stat_sets"] as NonNullable<NonNullable<RawSkillEntries[string]>["stat_sets"]>;
    const stats = new Map<string, number>();
    for (const statSet of sets) for (const [stat, highest] of statValues(statSet)) stats.set(stat, Math.max(stats.get(stat) ?? -Infinity, highest));
    const reviewed = decided.find(({ supportId }) => supportId === id);
    const names = categories.get(id);
    return [{
      id, name, partId,
      allowedTypes: expression(rules, "allowed_types", `${at}.support_gem`),
      excludedTypes: expression(rules, "excluded_types", `${at}.support_gem`),
      addedTypes: words(rules, "added_types", `${at}.support_gem`),
      addedMinionTypes: words(rules, "added_minion_types", `${at}.support_gem`),
      minions: minionAnswer(text, pobSkills[partId], partId),
      categories: names !== undefined
        ? { names, label: names.length > 0 ? "VERIFIED DATA" : "COMMUNITY EVIDENCE", source: names.length > 0 ? `${POB_GEMS}: gemFamily` : `${POB_GEMS}: the record has no gemFamily` }
        : reviewed === undefined ? null : { names: reviewed.categories, label: reviewed.label, source: reviewed.source },
      isLineage: field<boolean>(gem, "is_lineage", "boolean", where),
      color,
      craftingLevel: field<number>(gem, "crafting_level", "number", where),
      weights: { Strength: weight("strength"), Dexterity: weight("dexterity"), Intelligence: weight("intelligence") },
      stats,
      texts: [text, ...new Set(sets.flatMap(statTexts))].filter((line) => line !== ""),
    }];
  });
}

type StatText = { stat_text?: Record<string, string> };
const statTexts = (statSet: { static?: object; per_level?: Record<string, object> }): string[] =>
  [statSet.static, ...Object.values(statSet.per_level ?? {})].flatMap((level) => Object.values((level as StatText | undefined)?.stat_text ?? {}).map(plain));

export function readSupportTables(set: LoadedSnapshotSet): SupportTables {
  const table = (source: string, path: string): Row => row(readSnapshotJson(set, source, path), path);
  return {
    gems: table("repoe-poe2", GEMS),
    skills: table("repoe-poe2", SKILLS),
    pobGems: table("pob-data-poe2", POB_GEMS),
    pobSkills: Object.assign({}, ...POB_SUPPORT_FILES.map((file) => table("pob-data-poe2", file))) as Row,
  };
}

export const loadSupports = (set: LoadedSnapshotSet): SupportRecord[] => supportRecords(readSupportTables(set));

/** The parts of a skill record with their types. A part with no types in the data keeps "null". A support part does not act by itself. */
export function typedSkill(skill: Pick<SkillObject, "id" | "displayName" | "grantedSkills">, entries: RawSkillEntries): TypedSkill {
  return {
    id: skill.id,
    name: skill.displayName,
    parts: skill.grantedSkills.filter(({ id }) => !isSupportPart(id)).map(({ id }) => {
      const active = entries[id]?.active_skill;
      return { id, types: active?.types ?? null, minionTypes: active?.minion_types ?? [] };
    }),
  };
}
