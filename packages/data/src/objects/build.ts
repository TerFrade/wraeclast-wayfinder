// Build the phase 2A objects from a loaded snapshot set.
// Read data only through the phase 1 loader (readSnapshotJson). The patch rules of D-035 apply in loadSnapshotSet.
// The output is a pure function of the snapshot set: stable sort by id, no timestamps, stable key order.

import { z } from "zod";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet, type LoadSetOptions } from "../set.js";
import {
  OBJECTS_SCHEMA_VERSION,
  objectSet,
  type AscendancyObject,
  type ClassObject,
  type ExcludedEntry,
  type GapEntry,
  type GrantedSkill,
  type KeywordObject,
  type KeywordUse,
  type PassiveLink,
  type ObjectSet,
  type PobSkillQuality,
  type QualitySet,
  type SkillObject,
  type SourceRef,
  type SupportObject,
  type TagObject,
  type WeaponTypeObject,
} from "./schemas.js";
import { makeMarkResolver, type MarkResolution, type MarkRule, type PassiveNode } from "./marks.js";
import { makeMaxQuality, makeQuality, parseDefaultMaxQuality, qualityState, readPobQuality, readRepoeQuality, statIdsOf } from "./quality.js";
import { WEAPON_FLAGS } from "./weapon-flags.js";
import { classifyKeyword, cleanFormatting, isUncertain, parseMarks, TAG_CLASS, type TagClass } from "./keywords.js";

const MARK_RULES_NON_EXACT: Exclude<MarkRule, "exact">[] = ["case-insensitive", "plural-s", "alias", "passive"];
type KeywordPlace = KeywordUse["found"][number];

const REPOE = "repoe-poe2";
const GGG = "ggg-skilltree";
const F_CHARACTERS = "data/characters.json";
const F_ASCENDANCIES = "data/ascendancies.json";
const F_ITEM_CLASSES = "data/item_classes.json";
const F_GEMS = "data/skill_gems.json";
const F_SKILLS = "data/skills.json";
const F_GEM_TAGS = "data/gem_tags.json";
const F_KEYWORDS = "data/keywords.json";
const F_TREE = "data.json";
const POB = "pob-data-poe2";
/** The placeholder stat ID of repoe-poe2. It means "no quality text", so the alternate check counts it as empty. */
const DUMMY_STAT = "dummy_stat_display_nothing";
/** The PoB skill files. Each is a dictionary of skill entries keyed by the skills.json key. */
const POB_SKILL_FILES = ["act_dex", "act_int", "act_str", "glove", "minion", "other", "spectre", "sup_dex", "sup_int", "sup_str"].map((f) => `pob-data/poe2/Skills/${f}.json`);

/**
 * The weapon types, picked by hand from item_classes.json (D-036, T1 finding).
 * Each entry is a key in item_classes.json. "Warstaff" is the item class of Quarterstaves. "Staff" is Staves.
 * "Unarmed" is a key in item_classes.json, but its name is an empty string. The object has name null and a gap names it.
 * This layer links no skill to a weapon type. skills.json weapon_restrictions has values from patch 1.0.1 on, but some of its
 * lists are too wide, so no code uses it before a person compares it with the other sources (C58).
 * The gem field crafting_types has an unknown meaning. This layer keeps it raw and derives no rule from it.
 */
export const WEAPON_TYPE_IDS: readonly string[] = [
  "Claw",
  "Dagger",
  "Wand",
  "One Hand Sword",
  "One Hand Axe",
  "One Hand Mace",
  "Bow",
  "Staff",
  "Two Hand Sword",
  "Two Hand Axe",
  "Two Hand Mace",
  "Sceptre",
  "Spear",
  "Crossbow",
  "Flail",
  "Warstaff",
  "Talisman",
  "TrapTool",
  "Unarmed",
];

/** Ascendancy names with this prefix are unused test entries. */
const DNT_PREFIX = "[DNT-UNUSED]";
/**
 * Gems with this display name are placeholders, not real skills. The data has 45 of them.
 * T1 named only 9 (ReservationSkillGemUnknown*). The other 36 are SkillGemUnknown* and SupportGemUnknown*.
 * The rule uses the display name, so it covers all 45.
 */
const COMING_SOON_NAME = "Coming Soon";
/** Gems with a display name that starts with this text are unused developer entries. They are excluded, like the DNT ascendancies. */
const DNT_GEM_PREFIX = "[DNT";
/** Unique gems: UniqueSkillGem* and SkillGemUnique* (two key styles). */
const UNIQUE_GEM_KEY = /\/(UniqueSkillGem|SkillGemUnique)/;

// ---- Raw input shapes (only the fields that this layer reads) ----

const rawCharacter = z.looseObject({
  metadata_id: z.string(),
  integer_id: z.number().int(),
  name: z.string(),
  description: z.string().nullable().optional(),
  base_stats: z.looseObject({
    strength: z.number(),
    dexterity: z.number(),
    intelligence: z.number(),
    life: z.number(),
    mana: z.number(),
  }),
});
const rawAscendancy = z.looseObject({
  class_number: z.number().int(),
  disabled: z.boolean(),
  flavour_text: z.string(),
  name: z.string(),
  overrides_ascendancy: z.array(z.unknown()).nullable(),
  // character[0] is the class metadata id. character[1] is the class name.
  character: z.array(z.unknown()),
});
const rawItemClass = z.looseObject({
  name: z.string(),
  category: z.string().nullable(),
  category_id: z.string().nullable(),
});
const weights = z.looseObject({ dexterity: z.number(), intelligence: z.number(), strength: z.number() });
const rawGem = z.looseObject({
  base_item: z.looseObject({ display_name: z.string(), id: z.string(), release_state: z.string() }),
  color: z.string(),
  crafting_level: z.number(),
  crafting_types: z.array(z.string()).nullable(),
  gem_type: z.enum(["active", "support", "spirit"]),
  grants_skills: z.array(z.string()),
  recommended_supports: z.array(z.string()).optional(),
  requirement_weights: weights,
  support_text: z.string().nullable().optional(),
  is_lineage: z.boolean().optional(),
  tags: z.array(z.string()),
});
const rawKeyword = z.looseObject({ term: z.string(), definition: z.string() });
const rawTreeClass = z.looseObject({
  name: z.string(),
  base_str: z.number(),
  base_dex: z.number(),
  base_int: z.number(),
  ascendancies: z.array(z.looseObject({ id: z.string(), name: z.string().nullable() })),
});
const rawTreeNode = z.looseObject({ id: z.string().nullish(), skill: z.number().nullish(), name: z.string().nullish() });
const rawTree = z.looseObject({ classes: z.array(rawTreeClass), nodes: z.record(z.string(), rawTreeNode) });

// ---- Helpers ----

function qualityCounts(list: readonly { quality: { state: string } }[]): { known: number; noneInSource: number; unknown: number } {
  const n = (st: string): number => list.filter((x) => x.quality.state === st).length;
  return { known: n("known"), noneInSource: n("none-in-source"), unknown: n("unknown") };
}

/** Compare by UTF-16 code unit. It does not depend on the locale. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new Error(`Source data is not valid: ${what}: ${i?.path.join(".") ?? "(root)"}: ${i?.message ?? "unknown"}`);
  }
  return r.data;
}

function parseDict<T>(schema: z.ZodType<T>, value: unknown, what: string): Map<string, T> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`Source data is not valid: ${what} is not an object`);
  const out = new Map<string, T>();
  for (const k of Object.keys(value).sort(cmp)) out.set(k, parseOrThrow(schema, (value as Record<string, unknown>)[k], `${what}[${k}]`));
  return out;
}

function countList(values: Iterable<string>): { value: string; count: number }[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].sort((a, b) => cmp(a[0], b[0])).map(([value, count]) => ({ value, count }));
}

/** Sort object keys, deep. Arrays keep their order. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (typeof v === "object" && v !== null) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort(cmp)) o[k] = canonical((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
}

/** Stable JSON text of an object set: sorted keys, 2-space indent, final newline. */
export function serializeObjects(set: ObjectSet): string {
  return JSON.stringify(canonical(set), null, 2) + "\n";
}

export interface StatTexts {
  /** stat_sets[].static.stat_text values, stat_sets[].per_level[level].stat_text values and stat_sets[].label strings. */
  stat: string[];
  /** quality_stats[].stat and alt_quality_stats[].stat strings. */
  quality: string[];
}

/** The display text and the mark key of one gem_tags.json value. markKey is null when the value is not one whole mark. */
function analyseTag(value: string | null): { display: string | null; markKey: string | null } {
  if (value === null) return { display: null, markKey: null };
  const marks = parseMarks(value);
  const m = marks[0];
  const whole = marks.length === 1 && m !== undefined && value.trim() === `[${m.key}${m.display === null ? "" : "|" + m.display}]`;
  return whole ? { display: m.display ?? m.key, markKey: m.key } : { display: value, markKey: null };
}

/**
 * The strings that hold stat text in one skills.json entry, in two groups (see StatTexts).
 * Each group has no duplicates and keeps the order of a fixed walk.
 */
export function collectStatTexts(entry: Record<string, unknown>): StatTexts {
  const out = new Set<string>();
  const quality = new Set<string>();
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const addValues = (v: unknown): void => {
    if (!isObj(v)) return;
    for (const k of Object.keys(v).sort(cmp)) {
      const t = v[k];
      if (typeof t === "string") out.add(t);
    }
  };
  const sets = entry["stat_sets"];
  if (!Array.isArray(sets)) return { stat: [], quality: [] };
  for (const ss of sets) {
    if (!isObj(ss)) continue;
    const label = ss["label"];
    if (Array.isArray(label)) for (const x of label) if (typeof x === "string") out.add(x);
    const st = ss["static"];
    if (isObj(st)) {
      addValues(st["stat_text"]);
      for (const q of ["quality_stats", "alt_quality_stats"]) {
        const arr = st[q];
        if (Array.isArray(arr)) for (const x of arr) if (isObj(x) && typeof x["stat"] === "string") quality.add(x["stat"]);
      }
    }
    const pl = ss["per_level"];
    if (isObj(pl)) for (const lv of Object.keys(pl).sort(cmp)) {
      const l = pl[lv];
      if (isObj(l)) addValues(l["stat_text"]);
    }
  }
  return { stat: [...out], quality: [...quality] };
}

// ---- Build ----

export interface BuildOptions {
  /** The tag class map. Default: TAG_CLASS. A test can pass a smaller map to show the gap. */
  tagClassMap?: Readonly<Record<string, TagClass>>;
}

export function buildObjects(set: LoadedSnapshotSet, options: BuildOptions = {}): ObjectSet {
  const tagClassMap = options.tagClassMap ?? TAG_CLASS;
  const commitOf = (id: string): string => {
    const s = set.sources.find((x) => x.sourceId === id);
    if (s === undefined) throw new Error(`The snapshot set has no source "${id}".`);
    return s.commit;
  };
  const ref = (sourceId: string, file: string, key: string): SourceRef => ({ sourceId, commit: commitOf(sourceId), file, key });

  const gaps: GapEntry[] = [];
  const excluded: ExcludedEntry[] = [];

  // Read the files.
  const characters = parseOrThrow(z.array(rawCharacter), readSnapshotJson(set, REPOE, F_CHARACTERS), F_CHARACTERS);
  const ascRaw = parseDict(rawAscendancy, readSnapshotJson(set, REPOE, F_ASCENDANCIES), F_ASCENDANCIES);
  const itemClasses = parseDict(rawItemClass, readSnapshotJson(set, REPOE, F_ITEM_CLASSES), F_ITEM_CLASSES);
  const gems = parseDict(rawGem, readSnapshotJson(set, REPOE, F_GEMS), F_GEMS);
  const tree = parseOrThrow(rawTree, readSnapshotJson(set, GGG, F_TREE), F_TREE);
  const keywordsRaw = parseDict(rawKeyword, readSnapshotJson(set, REPOE, F_KEYWORDS), F_KEYWORDS);
  const gemTags = parseDict(z.string().nullable(), readSnapshotJson(set, REPOE, F_GEM_TAGS), F_GEM_TAGS);
  // Unresolved link marks, counted by place and key.
  const unresolved = new Map<string, { key: string; place: string; count: number }>();
  const noteUnresolved = (key: string, place: string): void => {
    const k = place + "\u0000" + key;
    const e = unresolved.get(k);
    if (e === undefined) unresolved.set(k, { key, place, count: 1 });
    else e.count++;
  };
  // Keyword ids that a tag display mark or gem text names.
  const usedByGems = new Set<string>();
  // Link mark resolution (D-038). A mark that rules 2 to 5 fix is counted here, not as a gap.
  const passiveNodes: PassiveNode[] = [];
  for (const n of Object.values(tree.nodes)) {
    if (typeof n.id === "string" && typeof n.skill === "number" && typeof n.name === "string") passiveNodes.push({ id: n.id, nodeId: n.skill, name: n.name });
  }
  const resolver = makeMarkResolver(keywordsRaw.keys(), passiveNodes);
  const byRule = new Map<string, { rule: Exclude<MarkRule, "exact">; mark: string; place: string; key: string; count: number }>();
  const noteRule = (r: MarkResolution, mark: string, place: string): void => {
    if (r.rule === "exact") return;
    const key = r.rule === "passive" ? `node ${r.nodeId} ${r.name}` : r.key;
    const k = [r.rule, mark, place, key].join("\u0000");
    const e = byRule.get(k);
    if (e === undefined) byRule.set(k, { rule: r.rule as Exclude<MarkRule, "exact">, mark, place, key, count: 1 });
    else e.count++;
  };
  const addPassive = (list: Map<number, PassiveLink>, r: MarkResolution, mark: string): void => {
    if (r.rule === "passive") list.set(r.nodeId, { nodeId: r.nodeId, name: r.name, mark });
  };
  const sortedPassive = (m: Map<number, PassiveLink>): PassiveLink[] => [...m.values()].sort((a, b) => a.nodeId - b.nodeId);

  // skills.json is big. Parse it once. Keep only the keys that a gem references.
  const skillsJson = readSnapshotJson(set, REPOE, F_SKILLS);
  if (typeof skillsJson !== "object" || skillsJson === null || Array.isArray(skillsJson)) throw new Error(`Source data is not valid: ${F_SKILLS} is not an object`);
  const skillsKeyCount = Object.keys(skillsJson).length;
  const wanted = new Set<string>();
  for (const g of gems.values()) for (const s of g.grants_skills) wanted.add(s);
  const skillsEntries = new Map<string, GrantedSkill>();
  const statTexts = new Map<string, StatTexts>();
  const repoeQuality = new Map<string, QualitySet[] | null>();
  // PoB quality records for the wanted keys. Without the PoB source, the map stays empty.
  const pobQuality = new Map<string, PobSkillQuality>();
  if (set.sources.some((x) => x.sourceId === POB)) {
    for (const file of POB_SKILL_FILES) {
      const dict = readSnapshotJson(set, POB, file);
      if (typeof dict !== "object" || dict === null || Array.isArray(dict)) throw new Error(`Source data is not valid: ${file} is not an object`);
      for (const k of Object.keys(dict).sort(cmp)) {
        if (!wanted.has(k)) continue;
        const e = (dict as Record<string, unknown>)[k];
        if (typeof e !== "object" || e === null || Array.isArray(e)) throw new Error(`Source data is not valid: ${file}[${k}] is not an object`);
        if (pobQuality.has(k)) throw new Error(`Source data is not valid: the skill key "${k}" is in more than one PoB skill file`);
        pobQuality.set(k, readPobQuality(k, file, e as Record<string, unknown>));
      }
    }
  }
  for (const k of [...wanted].sort(cmp)) {
    if (!Object.prototype.hasOwnProperty.call(skillsJson, k)) continue;
    const e = (skillsJson as Record<string, unknown>)[k];
    const entry = typeof e === "object" && e !== null && !Array.isArray(e) ? (e as Record<string, unknown>) : {};
    const active = entry["active_skill"];
    const a = typeof active === "object" && active !== null && !Array.isArray(active) ? (active as Record<string, unknown>) : null;
    const types = a !== null && Array.isArray(a["types"]) && a["types"].every((t) => typeof t === "string") ? (a["types"] as string[]) : null;
    statTexts.set(k, collectStatTexts(entry));
    repoeQuality.set(k, readRepoeQuality(k, entry));
    skillsEntries.set(k, {
      id: k,
      found: true,
      displayName: a !== null && typeof a["display_name"] === "string" ? a["display_name"] : null,
      description: a !== null && typeof a["description"] === "string" ? a["description"] : null,
      activeSkillTypes: types === null ? null : [...types],
      isSupport: typeof entry["is_support"] === "boolean" ? entry["is_support"] : null,
    });
  }

  // ---- Ascendancies ----
  const keptAsc = new Map<string, z.infer<typeof rawAscendancy>>();
  for (const [id, a] of ascRaw) {
    if (a.name.startsWith(DNT_PREFIX)) {
      excluded.push({ type: "ascendancy", id, reason: `The name "${a.name}" starts with ${DNT_PREFIX} (unused entry).` });
    } else if (a.disabled) {
      excluded.push({ type: "ascendancy", id, reason: `The entry has disabled true (name "${a.name}").` });
    } else keptAsc.set(id, a);
  }

  const classById = new Map(characters.map((c) => [c.metadata_id, c]));
  const treeClassByName = new Map(tree.classes.map((c) => [c.name, c]));
  const treeAscById = new Map<string, { name: string | null; className: string }>();
  for (const c of tree.classes) for (const a of c.ascendancies) treeAscById.set(a.id, { name: a.name, className: c.name });
  const treeAscCount = treeAscById.size;

  const ascendancies: AscendancyObject[] = [];
  for (const [id, a] of keptAsc) {
    const classId = a.character[0];
    const className = a.character[1];
    if (typeof classId !== "string" || typeof className !== "string") throw new Error(`Source data is not valid: ${F_ASCENDANCIES}[${id}].character has no class id and name`);
    const cls = classById.get(classId);
    if (cls === undefined) {
      gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `The class id "${classId}" is not in ${F_CHARACTERS}.` });
    } else if (cls.name !== className) {
      gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `The class name "${className}" in ${F_ASCENDANCIES} differs from "${cls.name}" in ${F_CHARACTERS}.` });
    }
    let overrides: string | null = null;
    if (a.overrides_ascendancy !== null) {
      const o = a.overrides_ascendancy[0];
      if (typeof o !== "string") throw new Error(`Source data is not valid: ${F_ASCENDANCIES}[${id}].overrides_ascendancy[0] is not text`);
      overrides = o;
      if (!ascRaw.has(o)) gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `overrides_ascendancy names "${o}", which is not in ${F_ASCENDANCIES}.` });
    }
    const t = treeAscById.get(id);
    let inTree = false;
    if (t === undefined) {
      gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `${REPOE} has "${a.name}", but ${GGG} ${F_TREE} has no ascendancy with this id.` });
    } else if (t.name !== a.name) {
      gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `${REPOE} name "${a.name}" differs from ${GGG} name ${t.name === null ? "null" : `"${t.name}"`}.` });
    } else {
      inTree = true;
      if (t.className !== className) {
        gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `${REPOE} class "${className}" differs from the ${GGG} class "${t.className}".` });
      }
    }
    const sources = [ref(REPOE, F_ASCENDANCIES, id)];
    if (t !== undefined) sources.push(ref(GGG, F_TREE, id));
    ascendancies.push({
      id,
      name: a.name,
      classId,
      className,
      classNumber: a.class_number,
      overridesAscendancyId: overrides,
      inTreeExport: inTree,
      flavourText: a.flavour_text,
      sources,
    });
  }
  // The tree export has a named ascendancy that this layer does not keep.
  for (const [id, t] of [...treeAscById].sort((x, y) => cmp(x[0], y[0]))) {
    if (t.name !== null && !keptAsc.has(id)) {
      gaps.push({ kind: "ascendancy-source-disagreement", id, reason: `${GGG} has "${t.name}" (class ${t.className}), but ${REPOE} ${F_ASCENDANCIES} has no kept entry with this id.` });
    }
  }
  ascendancies.sort((x, y) => cmp(x.id, y.id));

  // ---- Classes ----
  const classes: ClassObject[] = [];
  for (const c of characters) {
    const t = treeClassByName.get(c.name);
    if (t === undefined) {
      gaps.push({ kind: "class-source-disagreement", id: c.metadata_id, reason: `${REPOE} class "${c.name}" is not in ${GGG} ${F_TREE}.` });
    } else {
      const pairs: [string, number, number][] = [
        ["strength", c.base_stats.strength, t.base_str],
        ["dexterity", c.base_stats.dexterity, t.base_dex],
        ["intelligence", c.base_stats.intelligence, t.base_int],
      ];
      for (const [stat, a, b] of pairs) {
        if (a !== b) gaps.push({ kind: "class-source-disagreement", id: c.metadata_id, reason: `Base ${stat} is ${a} in ${REPOE} and ${b} in ${GGG}.` });
      }
    }
    classes.push({
      id: c.metadata_id,
      integerId: c.integer_id,
      name: c.name,
      description: c.description ?? null,
      baseStats: {
        strength: c.base_stats.strength,
        dexterity: c.base_stats.dexterity,
        intelligence: c.base_stats.intelligence,
        life: c.base_stats.life,
        mana: c.base_stats.mana,
      },
      ascendancyIds: ascendancies.filter((a) => a.classId === c.metadata_id).map((a) => a.id),
      inTreeExport: t !== undefined,
      sources: [ref(REPOE, F_CHARACTERS, c.metadata_id), ...(t !== undefined ? [ref(GGG, F_TREE, c.name)] : [])],
    });
  }
  for (const c of classes) {
    if (c.ascendancyIds.length === 0) {
      gaps.push({
        kind: "class-without-ascendancy",
        id: c.id,
        reason: `The class "${c.name}" has no kept ascendancy. The data has no release field for classes, so the code cannot tell if the class is playable.`,
      });
    }
  }
  classes.sort((x, y) => cmp(x.id, y.id));

  // ---- Weapon types ----
  const weaponTypes: WeaponTypeObject[] = [];
  for (const id of WEAPON_TYPE_IDS) {
    const ic = itemClasses.get(id);
    if (ic === undefined) {
      gaps.push({ kind: "weapon-type-missing", id, reason: `${F_ITEM_CLASSES} has no key "${id}". No weapon type object was made.` });
      excluded.push({ type: "weaponType", id, reason: `No key "${id}" in ${F_ITEM_CLASSES}.` });
      continue;
    }
    // The category can be one link mark, for example [Unarmed]. It resolves to a keyword.
    const cat = analyseTag(ic.category);
    let keywordId: string | null = null;
    if (cat.markKey !== null) {
      const r = resolver.resolve(cat.markKey);
      if (r !== null && r.rule !== "passive") {
        keywordId = r.key;
        noteRule(r, cat.markKey, "weapon-type-category");
      } else noteUnresolved(cat.markKey, "weapon-type-category");
    }
    let name: string | null = ic.name;
    if (ic.name === "") {
      const term = keywordId === null ? "" : keywordsRaw.get(keywordId)!.term;
      name = term === "" ? null : term;
      if (name === null) gaps.push({ kind: "weapon-type-name-missing", id, reason: `The entry "${id}" in ${F_ITEM_CLASSES} has an empty name, and the category gives no keyword term. The object has name null.` });
    }
    const flag = WEAPON_FLAGS[id];
    if (flag === undefined) throw new Error(`The weapon type "${id}" has no entry in WEAPON_FLAGS (weapon-flags.ts).`);
    weaponTypes.push({ id, name, rawName: ic.name, keywordId, category: ic.category, categoryId: ic.category_id, inGame: { ...flag }, sources: [ref(REPOE, F_ITEM_CLASSES, id)] });
  }
  weaponTypes.sort((x, y) => cmp(x.id, y.id));

  // ---- Gems ----
  const supportIds = new Set<string>();
  // Only supports that become objects count as targets. A link to an excluded placeholder is a gap.
  const isExcludedGem = (name: string): boolean => name === COMING_SOON_NAME || name.startsWith(DNT_GEM_PREFIX);
  for (const [id, g] of gems) if (g.gem_type === "support" && !isExcludedGem(g.base_item.display_name)) supportIds.add(id);
  // Tag keywords: the keyword id of each tag whose display value is a mark with a known key.
  const tagKeywordId = new Map<string, string>();
  for (const [id, value] of gemTags) {
    const a = analyseTag(value);
    const r = a.markKey === null ? null : resolver.resolve(a.markKey);
    if (r !== null && r.rule !== "passive") tagKeywordId.set(id, r.key);
  }

  const skills: SkillObject[] = [];
  const supports: SupportObject[] = [];
  const uniqueGemIds: string[] = [];
  let removedDuplicates = 0;
  let noRecommended = 0;

  const maxQuality = makeMaxQuality(parseDefaultMaxQuality(keywordsRaw.get("MaximumQuality")?.definition, keywordsRaw.get("Quality")?.definition));
  for (const [id, g] of gems) {
    if (g.base_item.display_name === COMING_SOON_NAME) {
      excluded.push({ type: g.gem_type === "support" ? "support" : "skill", id, reason: `Coming Soon placeholder (display name "${g.base_item.display_name}").` });
      continue;
    }
    if (g.base_item.display_name.startsWith(DNT_GEM_PREFIX)) {
      excluded.push({ type: g.gem_type === "support" ? "support" : "skill", id, reason: `The display name "${g.base_item.display_name}" starts with ${DNT_GEM_PREFIX} (unused developer entry).` });
      continue;
    }
    const grantedSkills: GrantedSkill[] = g.grants_skills.map(
      (s) => skillsEntries.get(s) ?? { id: s, found: false, displayName: null, description: null, activeSkillTypes: null, isSupport: null },
    );
    for (const s of grantedSkills) {
      if (!s.found) gaps.push({ kind: "dangling-grants-skill", id, reason: `grants_skills names "${s.id}", which is not a key in ${F_SKILLS}.` });
    }
    if (!grantedSkills.some((s) => s.found)) {
      gaps.push({
        kind: "gem-without-skill-entry",
        id,
        reason: g.grants_skills.length === 0 ? "The gem has an empty grants_skills list." : `No skill in grants_skills has an entry in ${F_SKILLS}.`,
      });
    }
    // Keywords: link marks in the description, the support text, the stat text and the quality text, and the keywords of the tags.
    const uses = new Map<string, Set<KeywordPlace>>();
    const gemPassive = new Map<number, PassiveLink>();
    const scan = (text: string | null | undefined, place: KeywordPlace): void => {
      if (text === null || text === undefined) return;
      for (const m of parseMarks(text)) {
        const r = resolver.resolve(m.key);
        if (r === null) noteUnresolved(m.key, place);
        else if (r.rule === "passive") {
          noteRule(r, m.key, place);
          addPassive(gemPassive, r, m.key);
        } else {
          noteRule(r, m.key, place);
          usedByGems.add(r.key);
          const cur = uses.get(r.key) ?? new Set<KeywordPlace>();
          cur.add(place);
          uses.set(r.key, cur);
        }
      }
    };
    for (const s of grantedSkills) {
      scan(s.description, "description");
      const st = statTexts.get(s.id);
      for (const t of st?.stat ?? []) scan(t, "stat-text");
      for (const t of st?.quality ?? []) scan(t, "quality-text");
    }
    for (const t of g.tags) {
      const kid = tagKeywordId.get(t);
      if (kid !== undefined) {
        usedByGems.add(kid);
        const cur = uses.get(kid) ?? new Set<KeywordPlace>();
        cur.add("tag");
        uses.set(kid, cur);
      }
    }
    scan(g.support_text, "support-text");
    const keywords: KeywordUse[] = [...uses.keys()].sort(cmp).map((k) => ({ id: k, found: [...uses.get(k)!].sort(cmp) as KeywordPlace[] }));
    if (keywords.length === 0) {
      gaps.push({ kind: "gem-without-keywords", id, reason: `The ${g.gem_type === "support" ? "support" : "skill"} text has no link mark that resolves to a keyword, and no tag gives a keyword.` });
    }
    // Quality: the stat sets of each granted skill that has an entry, and the PoB records for comparison.
    const foundSkills = grantedSkills.filter((s) => s.found);
    const perSkill = foundSkills.map((s) => repoeQuality.get(s.id) ?? null);
    const qSets = perSkill.flatMap((p) => p ?? []);
    const qState = qualityState(foundSkills.length, grantedSkills.length, perSkill);
    const pobRecords = g.grants_skills.map((s) => pobQuality.get(s)).filter((x): x is PobSkillQuality => x !== undefined);
    const qSources: { source: string; commit: string; file: string; key: string }[] = [
      ...foundSkills.map((s) => ({ source: REPOE, commit: commitOf(REPOE), file: F_SKILLS, key: s.id })),
      ...pobRecords.map((p) => ({ source: POB, commit: commitOf(POB), file: p.file, key: p.skillId })),
    ];
    if (qState === "unknown") {
      const why: string[] = [];
      for (const s of grantedSkills) {
        const p = repoeQuality.get(s.id);
        if (!s.found) why.push(`${s.id}: no entry in ${F_SKILLS}`);
        else if (p === null || p === undefined) why.push(`${s.id}: no stat_sets list`);
        else if (p.length === 0) why.push(`${s.id}: empty stat_sets list`);
        else {
          const noBase = p.filter((x) => x.base === null).length;
          const noAlt = p.filter((x) => x.alternate === null).length;
          if (noBase > 0 || noAlt > 0) why.push(`${s.id}: ${p.length} stat set(s), quality_stats missing in ${noBase}, alt_quality_stats missing in ${noAlt}`);
        }
      }
      gaps.push({ kind: g.gem_type === "support" ? "quality-missing-support" : "quality-missing", id, reason: `The quality is unknown (key missing in the source). ${why.join("; ")}.` });
    }
    // Compare the two sources for each granted skill that both have, on stat IDs and on non-zero state only. The scale is not compared.
    for (const pr of pobRecords) {
      const rs = repoeQuality.get(pr.skillId);
      // The alternate lists (alt_quality_stats in repoe-poe2, altQualityStats in PoB): compare the stat ID sets only.
      // dummy_stat_display_nothing counts as empty. The scale is not compared.
      if (rs !== null && rs !== undefined && rs.length > 0 && rs.every((x) => x.alternate !== null) && pr.altQualityStats !== null) {
        const real = (ids: string[]): string[] => ids.filter((x) => x !== DUMMY_STAT);
        const rAlt = real(statIdsOf(rs.flatMap((x) => x.alternate ?? [])));
        const pAlt = real([...new Set(pr.altQualityStats.map((x) => x.statId))].sort(cmp));
        if (rAlt.join("\u0000") !== pAlt.join("\u0000")) {
          gaps.push({ kind: "quality-source-disagreement", id, reason: `Skill ${pr.skillId}: alternate quality stat IDs are [${rAlt.join(", ")}] in ${REPOE} and [${pAlt.join(", ")}] in ${POB}.` });
        }
      }
      if (rs === null || rs === undefined || rs.length === 0 || rs.some((x) => x.base === null) || pr.qualityStats === null) continue;
      const rBase = rs.flatMap((x) => x.base ?? []);
      const rIds = statIdsOf(rBase);
      const pIds = [...new Set(pr.qualityStats.map((x) => x.statId))].sort(cmp);
      const rNonZero = rBase.some((x) => Object.values(x.stats).some((n) => n !== 0));
      const pNonZero = pr.qualityStats.some((x) => x.value !== 0);
      if (rIds.join("\u0000") !== pIds.join("\u0000")) {
        gaps.push({ kind: "quality-source-disagreement", id, reason: `Skill ${pr.skillId}: quality stat IDs are [${rIds.join(", ")}] in ${REPOE} and [${pIds.join(", ")}] in ${POB}.` });
      } else if (rNonZero !== pNonZero) {
        gaps.push({ kind: "quality-source-disagreement", id, reason: `Skill ${pr.skillId}: the quality has a non-zero value in ${rNonZero ? REPOE : POB} only.` });
      }
    }
    const quality = makeQuality(qState, qSets, pobRecords.length === 0 ? null : pobRecords, qSources, maxQuality);
    const isUnique = UNIQUE_GEM_KEY.test(id);
    if (isUnique) uniqueGemIds.push(id);
    const common = {
      id,
      displayName: g.base_item.display_name,
      tags: [...g.tags],
      color: g.color,
      attributeRequirementPercent: { dexterity: g.requirement_weights.dexterity, intelligence: g.requirement_weights.intelligence, strength: g.requirement_weights.strength },
      craftingLevel: g.crafting_level,
      craftingTypes: g.crafting_types === null ? null : [...g.crafting_types],
      grantsSkills: [...g.grants_skills],
      grantedSkills,
      keywords,
      passiveLinks: sortedPassive(gemPassive),
      isUnique,
      releaseState: g.base_item.release_state,
      quality,
      sources: [
        ref(REPOE, F_GEMS, id),
        ...g.grants_skills.filter((s) => skillsEntries.has(s)).map((s) => ref(REPOE, F_SKILLS, s)),
      ],
    };
    if (g.gem_type === "support") {
      supports.push({ ...common, supportText: g.support_text ?? null, isLineage: g.is_lineage ?? false });
    } else {
      const rec = g.recommended_supports ?? [];
      const dedup = [...new Set(rec)];
      removedDuplicates += rec.length - dedup.length;
      if (rec.length === 0) noRecommended++;
      for (const r of dedup) {
        if (!supportIds.has(r)) {
          const other = gems.get(r);
          if (other !== undefined && other.base_item.display_name.startsWith(DNT_GEM_PREFIX)) {
            gaps.push({
              kind: "recommended-support-is-dnt",
              id,
              reason: `recommended_supports names "${r}", which is an excluded gem with display name "${other.base_item.display_name}" (gem_type "${other.gem_type}").`,
            });
            continue;
          }
          gaps.push({
            kind: "dangling-recommended-support",
            id,
            reason: other === undefined
              ? `recommended_supports names "${r}", which is not a key in ${F_GEMS}.`
              : other.base_item.display_name === COMING_SOON_NAME
                ? `recommended_supports names "${r}", which is an excluded "${COMING_SOON_NAME}" placeholder (gem_type "${other.gem_type}").`
                : `recommended_supports names "${r}", which exists in ${F_GEMS} with gem_type "${other.gem_type}", not "support".`,
          });
        }
      }
      skills.push({ ...common, kind: g.gem_type, recommendedSupports: dedup });
    }
  }
  skills.sort((x, y) => cmp(x.id, y.id));
  supports.sort((x, y) => cmp(x.id, y.id));
  uniqueGemIds.sort(cmp);

  // Duplicate display names, within skills and within supports.
  for (const [label, list] of [["skill", skills], ["support", supports]] as const) {
    const byName = new Map<string, string[]>();
    for (const o of list) byName.set(o.displayName, [...(byName.get(o.displayName) ?? []), o.id]);
    for (const [name, ids] of [...byName].sort((x, y) => cmp(x[0], y[0]))) {
      if (ids.length > 1) gaps.push({ kind: "duplicate-display-name", id: name, reason: `${ids.length} ${label} objects share this display name: ${ids.join(", ")}.` });
    }
  }

  // ---- Tags ----
  const gemTagCount = new Map<string, number>();
  for (const o of [...skills, ...supports]) for (const t of o.tags) gemTagCount.set(t, (gemTagCount.get(t) ?? 0) + 1);
  const tags: TagObject[] = [];
  for (const [id, value] of gemTags) {
    const a = analyseTag(value);
    const display = a.display;
    let keywordId: string | null = null;
    if (a.markKey !== null) {
      const r = resolver.resolve(a.markKey);
      if (r !== null && r.rule !== "passive") {
        keywordId = r.key;
        noteRule(r, a.markKey, "tag-display");
        if ((gemTagCount.get(id) ?? 0) > 0) usedByGems.add(r.key);
      } else noteUnresolved(a.markKey, "tag-display");
    }
    const cls = Object.prototype.hasOwnProperty.call(tagClassMap, id) ? tagClassMap[id]! : null;
    if (cls === null) gaps.push({ kind: "tag-without-class", id, reason: `The tag is a key in ${F_GEM_TAGS}, but the class map has no entry for it.` });
    tags.push({ id, display, keywordId, class: cls, gemCount: gemTagCount.get(id) ?? 0, sources: [ref(REPOE, F_GEM_TAGS, id)] });
  }
  for (const [t, n] of [...gemTagCount].sort((x, y) => cmp(x[0], y[0]))) {
    if (!gemTags.has(t)) gaps.push({ kind: "tag-without-class", id: t, reason: `${n} gem objects carry this tag. It is not a key in ${F_GEM_TAGS}, so no tag object exists and the class map is not used.` });
  }
  tags.sort((x, y) => cmp(x.id, y.id));

  // ---- Keywords ----
  const keywordObjects: KeywordObject[] = [];
  for (const [id, k] of keywordsRaw) {
    const definition = cleanFormatting(k.definition);
    const links = new Set<string>();
    const kwPassive = new Map<number, PassiveLink>();
    for (const m of parseMarks(definition)) {
      const r = resolver.resolve(m.key);
      if (r === null) noteUnresolved(m.key, "keyword-definition");
      else {
        noteRule(r, m.key, "keyword-definition");
        if (r.rule === "passive") addPassive(kwPassive, r, m.key);
        else if (r.key !== id) links.add(r.key);
      }
    }
    const cls = classifyKeyword(id, k.term, k.definition);
    keywordObjects.push({
      id,
      term: k.term,
      definition,
      rawDefinition: k.definition,
      links: [...links].sort(cmp),
      passiveLinks: sortedPassive(kwPassive),
      class: cls.class,
      classRule: cls.rule,
      sources: [ref(REPOE, F_KEYWORDS, id)],
    });
  }
  keywordObjects.sort((x, y) => cmp(x.id, y.id));
  const namedByUsed = new Set<string>();
  for (const k of keywordObjects) if (usedByGems.has(k.id)) for (const l of k.links) namedByUsed.add(l);
  for (const k of keywordObjects) {
    if (k.class === "empty") gaps.push({ kind: "keyword-empty", id: k.id, reason: "The term and the definition are both empty." });
    if (isUncertain({ class: k.class, rule: k.classRule }, usedByGems.has(k.id), namedByUsed.has(k.id))) {
      gaps.push({
        kind: "keyword-class-uncertain",
        id: k.id,
        reason: k.class === "mechanic"
          ? `Class mechanic by default ("${k.term}"), but no tag or gem text names it, and no used keyword links to it.`
          : `Class non-mechanic by rule ${k.classRule} ("${k.term}"), but gem data names it.`,
      });
    }
  }
  const unresolvedList = [...unresolved.values()].sort((x, y) => cmp(x.key, y.key) || cmp(x.place, y.place));
  const lowerKeys = new Map<string, string>();
  for (const k of keywordsRaw.keys()) lowerKeys.set(k.toLowerCase(), k);
  for (const u of unresolvedList) {
    const near = lowerKeys.get(u.key.toLowerCase());
    gaps.push({
      kind: "unresolved-link-mark",
      id: u.key,
      reason: `${u.count} mark(s) in ${u.place} have no keyword with this exact key.${near !== undefined ? ` A key with other case exists: "${near}".` : ""}`,
    });
  }

  excluded.sort((x, y) => cmp(x.type, y.type) || cmp(x.id, y.id));
  gaps.sort((x, y) => cmp(x.kind, y.kind) || cmp(x.id, y.id) || cmp(x.reason, y.reason));

  const gapCounts: Record<string, number> = {};
  for (const k of ["gem-without-skill-entry", "dangling-grants-skill", "dangling-recommended-support", "duplicate-display-name", "ascendancy-source-disagreement", "class-source-disagreement", "weapon-type-missing", "tag-without-class", "unresolved-link-mark", "keyword-empty", "keyword-class-uncertain", "gem-without-keywords", "recommended-support-is-dnt", "class-without-ascendancy", "weapon-type-name-missing", "quality-source-disagreement", "quality-missing", "quality-missing-support"]) gapCounts[k] = 0;
  for (const g of gaps) gapCounts[g.kind] = (gapCounts[g.kind] ?? 0) + 1;

  const gemList = [...gems.values()];
  const allTypes: string[] = [];
  for (const s of skills) for (const gs of s.grantedSkills) for (const t of gs.activeSkillTypes ?? []) allTypes.push(t);
  const allCrafting: string[] = [];
  for (const o of [...skills, ...supports]) for (const t of o.craftingTypes ?? []) allCrafting.push(t);

  const result: ObjectSet = {
    schemaVersion: OBJECTS_SCHEMA_VERSION,
    patch: set.patch,
    hasUnverifiedPatch: set.hasUnverifiedPatch,
    sources: set.sources.map((s) => ({ sourceId: s.sourceId, commit: s.commit })).sort((x, y) => cmp(x.sourceId, y.sourceId)),
    classes,
    ascendancies,
    weaponTypes,
    skills,
    supports,
    tags,
    keywords: keywordObjects,
    excluded,
    gaps,
    summary: {
      counts: {
        classes: classes.length,
        ascendancies: ascendancies.length,
        weaponTypes: weaponTypes.length,
        skills: skills.length,
        skillsActive: skills.filter((s) => s.kind === "active").length,
        skillsSpirit: skills.filter((s) => s.kind === "spirit").length,
        supports: supports.length,
        tags: tags.length,
        keywords: keywordObjects.length,
        excluded: excluded.length,
      },
      sourceCounts: {
        classes: characters.length,
        ascendanciesRepoe: ascRaw.size,
        ascendanciesTreeExport: treeAscCount,
        itemClasses: itemClasses.size,
        gems: gemList.length,
        gemsActive: gemList.filter((g) => g.gem_type === "active").length,
        gemsSupport: gemList.filter((g) => g.gem_type === "support").length,
        gemsSpirit: gemList.filter((g) => g.gem_type === "spirit").length,
        skillsJsonKeys: skillsKeyCount,
        gemTags: gemTags.size,
        keywords: keywordsRaw.size,
      },
      gapCounts,
      uniqueGemIds,
      tagClasses: countList(tags.map((t) => t.class ?? "(no class)")),
      keywordClasses: countList(keywordObjects.map((k) => k.class)),
      unresolvedMarks: unresolvedList,
      resolvedMarks: [...byRule.values()].sort((x, y) => cmp(x.rule, y.rule) || cmp(x.mark, y.mark) || cmp(x.place, y.place) || cmp(x.key, y.key)),
      resolvedByRule: MARK_RULES_NON_EXACT.map((rule) => ({ value: rule, count: [...byRule.values()].filter((e) => e.rule === rule).reduce((a, e) => a + e.count, 0) })),
      skillsWithoutKeywords: skills.filter((x) => x.keywords.length === 0).length,
      supportsWithoutKeywords: supports.filter((x) => x.keywords.length === 0).length,
      qualityStates: { skills: qualityCounts(skills), supports: qualityCounts(supports) },
      rawFacts: {
        activeSkillTypes: countList(allTypes),
        craftingTypes: countList(allCrafting),
        skillsWithoutRecommendedSupports: noRecommended,
        duplicateRecommendedSupportsRemoved: removedDuplicates,
      },
    },
  };
  // Check the result against the schema before it leaves this function.
  return objectSet.parse(result);
}

export interface LoadObjectsOptions extends LoadSetOptions {
  /** Path of the set file. Default: data/snapshot-set.json. */
  setPath?: string;
}

/** Load the snapshot set (patch rules of D-035 apply) and build the objects. */
export function loadObjects(opts: LoadObjectsOptions = {}): ObjectSet {
  const { setPath, ...loadOpts } = opts;
  const set = loadSnapshotSet(readSnapshotSetFile(setPath), loadOpts);
  return buildObjects(set);
}
