// Build the phase 2C modifier objects from a loaded snapshot set.
// Read data only through the phase 1 loader (readSnapshotFile, readSnapshotJson). The patch rules of D-035 apply in loadSnapshotSet.
// The output is a pure function of the snapshot set: stable sort, no timestamps, stable key order.
// The work has two steps. readModifierData reads the files. buildModifiersFromData is pure and has no file access.

import { z } from "zod";
import { loadSnapshotSet, readSnapshotFile, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet, type LoadSetOptions } from "../set.js";
import { CORE_ALIASES, MODIFIER_NAME_RULE, cleanTemplate, foldName, isTakenCore, reduceTemplate, slotsToHash, stripMarkup, type Reduced, type ReduceFailure, type StatKind } from "./modifier-name.js";
import {
  MODIFIERS_SCHEMA_VERSION,
  STAT_KINDS,
  modifierSet,
  type ModifierObject,
  type ModifierSet,
  type ModifierStat,
  type NoTemplateStat,
  type TextPick,
  type TextSource,
  type UnreducedStat,
} from "./modifier-schemas.js";
import type { SourceRef } from "./schemas.js";

const REPOE = "repoe-poe2";
const POB = "pob-data-poe2";
const GGG = "ggg-skilltree";
const F_MODS = "data/mods.json";
const F_SKILLS = "data/skills.json";
const F_REPOE_STAT_DESC = "data/stat_translations/stat_descriptions.json";
const F_SSM = "pob-data/poe2/SkillStatMap.json";
const F_TREE = "data.json";
const POB_DESC_DIR = "pob-data/poe2/StatDescriptions/";
const POB_MAIN_FILE = `${POB_DESC_DIR}stat_descriptions.json`;
const POB_SPECIFIC_DIR = `${POB_DESC_DIR}Specific_Skill_Stat_Descriptions/`;
/** The samples that the report keeps in a list. */
const SAMPLE = 20;

// ---- Small helpers ----

/** Compare by UTF-16 code unit. It does not depend on the locale. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function countList(values: Iterable<string>): { value: string; count: number }[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].sort((a, b) => cmp(a[0], b[0])).map(([value, count]) => ({ value, count }));
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Sort object keys, deep. Arrays keep their order. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (isObj(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort(cmp)) o[k] = canonical(v[k]);
    return o;
  }
  return v;
}

/** Stable JSON text of a modifier set: sorted keys, 2-space indent, final newline. */
export function serializeModifiers(set: ModifierSet): string {
  return JSON.stringify(canonical(set), null, 2) + "\n";
}

// ---- Input shapes ----

export type PobTier = "main" | "other" | "skill-specific";

export interface PobEntry {
  key: string;
  stats: string[];
  /**
   * The text variants in file order.
   * negate is true when a handler of the variant has "negate" in its name.
   * negativeRange is true when the first range of the "limit" list ends below zero.
   * Example of such a range: ["#", -1].
   */
  variants: { text: string; negate: boolean; negativeRange: boolean }[];
}

export interface PobFile {
  file: string;
  tier: PobTier;
  entries: Map<string, PobEntry>;
  /** The stat ID to entry key map (the index of the file). */
  index: Map<string, string>;
  /** The "parent" key of the file: the name of the file that this file includes. null when the file has no such key. */
  parent: string | null;
}

/** One skill-only text. The numbers of the text became slots. */
export interface SkillText {
  template: string;
  /** true when the stat_text key lists two or more stat IDs. */
  multi: boolean;
  /** The first skill key (sorted) that has this text. */
  skill: string;
}

export interface SsmMod {
  name: string;
  type: string;
  flags: number;
}

export interface ModifierData {
  patch: string;
  hasUnverifiedPatch: boolean;
  commits: { sourceId: string; commit: string }[];
  /** In priority order: main, other files, skill-specific files. */
  pobFiles: PobFile[];
  mods: Map<string, { mods: number; domains: Set<string>; textAvailable: boolean }>;
  skills: Map<string, { skills: number; text: SkillText | null }>;
  skillStatEntriesWithoutId: number;
  ssm: Map<string, SsmMod[]>;
  /** The lines of the passive tree stat text. null when the source is not in the set. */
  treeLines: string[] | null;
  strictJson: { sourceId: string; file: string; parses: boolean; entries: number; entriesWithEnglish: number }[];
}

// ---- Read the files ----

const SLOT_FOR_NUMBER = /[+-]?\d+(?:\.\d+)?/g;

/** Turn the numbers of a rendered skill text into slots {0}, {1} ... */
export function numbersToSlots(text: string): string {
  let i = 0;
  return cleanTemplate(text).replace(SLOT_FOR_NUMBER, (m) => (m.startsWith("+") ? `+{${i++}}` : `{${i++}}`));
}

/** true when the first range of a "limit" list has an upper bound below zero. Other shapes give false. */
function hasNegativeRange(limit: unknown): boolean {
  if (!Array.isArray(limit)) return false;
  const first: unknown = limit[0];
  return Array.isArray(first) && typeof first[1] === "number" && first[1] < 0;
}

/** Parse one PoB StatDescriptions file. Throws when the shape is not the known one. */
export function parsePobFile(file: string, tier: PobTier, json: unknown): PobFile {
  if (!isObj(json)) throw new Error(`Source data is not valid: ${file} is not an object`);
  const entries = new Map<string, PobEntry>();
  const index = new Map<string, string>();
  let parent: string | null = null;
  for (const k of Object.keys(json).sort(cmp)) {
    const v = json[k];
    if (k === "parent") {
      if (typeof v !== "string") throw new Error(`Source data is not valid: ${file}.parent is not text`);
      parent = v;
    } else if (/^[0-9]+$/.test(k)) {
      if (!isObj(v) || !Array.isArray(v["stats"]) || !v["stats"].every((s) => typeof s === "string")) {
        throw new Error(`Source data is not valid: ${file}[${k}] has no stats list of text`);
      }
      const raw = v["1"];
      const variants: PobEntry["variants"] = [];
      if (raw !== undefined) {
        if (!Array.isArray(raw)) throw new Error(`Source data is not valid: ${file}[${k}]["1"] is not a list`);
        for (const x of raw) {
          if (!isObj(x) || typeof x["text"] !== "string") throw new Error(`Source data is not valid: ${file}[${k}] has a variant with no text`);
          const negate = Object.keys(x).some((kk) => /^[0-9]+$/.test(kk) && isObj(x[kk]) && typeof x[kk]["k"] === "string" && (x[kk]["k"] as string).includes("negate"));
          variants.push({ text: x["text"], negate, negativeRange: hasNegativeRange(x["limit"]) });
        }
      }
      entries.set(k, { key: k, stats: v["stats"] as string[], variants });
    } else {
      if (typeof v !== "number") throw new Error(`Source data is not valid: ${file}[${k}] is not an entry number`);
      index.set(k, String(v));
    }
  }
  for (const [id, key] of index) if (!entries.has(key)) throw new Error(`Source data is not valid: ${file} index "${id}" names the missing entry ${key}`);
  return { file, tier, entries, index, parent };
}

/**
 * The positive variant of an entry. null when the entry has no text.
 * The choice has three steps.
 * Skip the variants with a negate handler.
 * Of the rest, take the first variant that has no negative range.
 * If none is left, take the first variant that has no negate handler.
 * If there is no such variant, take the first variant.
 * A variant with a negative range, such as "reduced" for ["#", -1], does not give the positive text.
 */
export function positiveVariant(entry: PobEntry): string | null {
  if (entry.variants.length === 0) return null;
  const plain = entry.variants.filter((v) => !v.negate);
  return (plain.find((v) => !v.negativeRange) ?? plain[0] ?? entry.variants[0]!).text;
}

const rawMods = z.record(
  z.string(),
  z.looseObject({ domain: z.string(), stats: z.array(z.looseObject({ id: z.string() })), text: z.unknown().optional() }),
);

function readMods(set: LoadedSnapshotSet): ModifierData["mods"] {
  const r = rawMods.safeParse(readSnapshotJson(set, REPOE, F_MODS));
  if (!r.success) {
    const i = r.error.issues[0];
    throw new Error(`Source data is not valid: ${F_MODS}: ${i?.path.join(".") ?? "(root)"}: ${i?.message ?? "unknown"}`);
  }
  const out = new Map<string, { mods: number; domains: Set<string>; textAvailable: boolean }>();
  for (const k of Object.keys(r.data).sort(cmp)) {
    const m = r.data[k]!;
    const ids = new Set(m.stats.map((s) => s.id));
    const single = m.stats.length === 1 && typeof m.text === "string" && m.text.trim() !== "";
    for (const id of ids) {
      const e = out.get(id) ?? { mods: 0, domains: new Set<string>(), textAvailable: false };
      e.mods++;
      e.domains.add(m.domain);
      if (single) e.textAvailable = true;
      out.set(id, e);
    }
  }
  return out;
}

function readSkills(set: LoadedSnapshotSet): { skills: ModifierData["skills"]; withoutId: number } {
  const json = readSnapshotJson(set, REPOE, F_SKILLS);
  if (!isObj(json)) throw new Error(`Source data is not valid: ${F_SKILLS} is not an object`);
  const users = new Map<string, Set<string>>();
  const texts = new Map<string, Map<string, SkillText>>();
  let withoutId = 0;
  const note = (id: string, skill: string): void => {
    const s = users.get(id) ?? new Set<string>();
    s.add(skill);
    users.set(id, s);
  };
  const addTexts = (st: unknown, skill: string): void => {
    if (!isObj(st)) return;
    for (const key of Object.keys(st).sort(cmp)) {
      const t = st[key];
      if (typeof t !== "string") continue;
      const ids = key.split("\n").filter((x) => x !== "");
      const template = numbersToSlots(t);
      for (const id of ids) {
        note(id, skill);
        const per = texts.get(id) ?? new Map<string, SkillText>();
        if (!per.has(template)) per.set(template, { template, multi: ids.length > 1, skill });
        texts.set(id, per);
      }
    }
  };
  for (const skill of Object.keys(json).sort(cmp)) {
    const entry = json[skill];
    if (!isObj(entry) || !Array.isArray(entry["stat_sets"])) continue;
    for (const ss of entry["stat_sets"]) {
      if (!isObj(ss)) continue;
      const st = ss["static"];
      if (isObj(st)) {
        if (Array.isArray(st["stats"])) {
          for (const x of st["stats"]) {
            if (isObj(x) && typeof x["id"] === "string") note(x["id"], skill);
            else withoutId++;
          }
        }
        addTexts(st["stat_text"], skill);
      }
      const pl = ss["per_level"];
      if (isObj(pl)) for (const lv of Object.keys(pl).sort(cmp)) if (isObj(pl[lv])) addTexts(pl[lv]["stat_text"], skill);
    }
  }
  const out: ModifierData["skills"] = new Map();
  for (const id of [...users.keys()].sort(cmp)) {
    const per = texts.get(id);
    const text = per === undefined ? null : per.get([...per.keys()].sort(cmp)[0]!)!;
    out.set(id, { skills: users.get(id)!.size, text });
  }
  return { skills: out, withoutId };
}

/**
 * Read SkillStatMap.json. An entry is a list of mods, or an object.
 * In an object, the digit keys ("1", "2" ...) hold the mods. The other keys (for example "div") are scale values.
 * The reader skips a mod with no name or no type text.
 */
function readSsm(set: LoadedSnapshotSet): Map<string, SsmMod[]> {
  const json = readSnapshotJson(set, POB, F_SSM);
  if (!isObj(json)) throw new Error(`Source data is not valid: ${F_SSM} is not an object`);
  const out = new Map<string, SsmMod[]>();
  for (const id of Object.keys(json).sort(cmp)) {
    const v = json[id];
    let list: unknown[];
    if (Array.isArray(v)) list = v;
    else if (isObj(v)) list = Object.keys(v).filter((k) => /^[0-9]+$/.test(k)).sort((x, y) => Number(x) - Number(y)).map((k) => v[k]);
    else throw new Error(`Source data is not valid: ${F_SSM}[${id}] is not a list or an object`);
    const mods: SsmMod[] = [];
    for (const x of list) {
      if (!isObj(x) || typeof x["name"] !== "string" || typeof x["type"] !== "string") continue;
      mods.push({ name: x["name"], type: x["type"], flags: typeof x["flags"] === "number" ? x["flags"] : 0 });
    }
    out.set(id, mods);
  }
  return out;
}

function readTreeLines(set: LoadedSnapshotSet): string[] | null {
  if (!set.sources.some((s) => s.sourceId === GGG)) return null;
  const json = readSnapshotJson(set, GGG, F_TREE);
  if (!isObj(json) || !isObj(json["nodes"])) throw new Error(`Source data is not valid: ${F_TREE} has no nodes object`);
  const lines: string[] = [];
  for (const id of Object.keys(json["nodes"]).sort(cmp)) {
    const n = (json["nodes"] as Record<string, unknown>)[id];
    if (!isObj(n) || !Array.isArray(n["stats"])) continue;
    for (const s of n["stats"]) if (typeof s === "string") lines.push(s);
  }
  return lines;
}

function readStrictJson(set: LoadedSnapshotSet): ModifierData["strictJson"] {
  const out: ModifierData["strictJson"] = [];
  const probe = (sourceId: string, file: string): void => {
    const src = set.sources.find((s) => s.sourceId === sourceId);
    if (src === undefined || !src.manifest.files.some((f) => f.path === file)) return;
    const text = readSnapshotFile(set, sourceId, file).toString("utf8");
    try {
      const j: unknown = JSON.parse(text);
      const list = Array.isArray(j) ? j : isObj(j) ? Object.keys(j).filter((k) => /^[0-9]+$/.test(k)).map((k) => j[k]) : [];
      const withEnglish = list.filter((e) => isObj(e) && Array.isArray(e["English"]) && e["English"].length > 0).length;
      out.push({ sourceId, file, parses: true, entries: list.length, entriesWithEnglish: withEnglish });
    } catch {
      out.push({ sourceId, file, parses: false, entries: 0, entriesWithEnglish: 0 });
    }
  };
  probe(POB, POB_MAIN_FILE);
  probe(REPOE, F_REPOE_STAT_DESC);
  return out;
}

/** Read every input of the modifier layer from a loaded snapshot set. */
export function readModifierData(set: LoadedSnapshotSet): ModifierData {
  const pobSrc = set.sources.find((s) => s.sourceId === POB);
  if (pobSrc === undefined) throw new Error(`The snapshot set has no source "${POB}".`);
  const paths = pobSrc.manifest.files.map((f) => f.path).filter((p) => p.startsWith(POB_DESC_DIR) && p.endsWith(".json")).sort(cmp);
  if (!paths.includes(POB_MAIN_FILE)) throw new Error(`The manifest of ${POB} has no ${POB_MAIN_FILE}.`);
  const tierOf = (p: string): PobTier => (p === POB_MAIN_FILE ? "main" : p.startsWith(POB_SPECIFIC_DIR) ? "skill-specific" : "other");
  const rank: Record<PobTier, number> = { main: 0, other: 1, "skill-specific": 2 };
  const ordered = [...paths].sort((a, b) => rank[tierOf(a)] - rank[tierOf(b)] || cmp(a, b));
  const pobFiles = ordered.map((p) => parsePobFile(p, tierOf(p), readSnapshotJson(set, POB, p)));
  const { skills, withoutId } = readSkills(set);
  return {
    patch: set.patch,
    hasUnverifiedPatch: set.hasUnverifiedPatch,
    commits: set.sources.map((s) => ({ sourceId: s.sourceId, commit: s.commit })).sort((a, b) => cmp(a.sourceId, b.sourceId)),
    pobFiles,
    mods: readMods(set),
    skills,
    skillStatEntriesWithoutId: withoutId,
    ssm: readSsm(set),
    treeLines: readTreeLines(set),
    strictJson: readStrictJson(set),
  };
}

// ---- Build ----

/** A tree text line or a template line in one comparable form: no markup, numbers and slots as "#", no "+" before "#", folded. */
export function comparableLine(text: string): string {
  return foldName(slotsToHash(cleanTemplate(text)).replace(/\d+(?:\.\d+)?/g, "#").replace(/\+#/g, "#"));
}

/** Split a camel-case or snake-case name into lower-case words. */
export function nameWords(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_:]+/g, " ").toLowerCase().split(/\s+/).filter((w) => w !== "");
}

function wordMatches(a: string, b: string): boolean {
  return a === b || (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b));
}

interface Template {
  text: string;
  statCount: number;
  textSource: TextSource;
  /** How the template was picked inside the source file. */
  pick: TextPick;
  file: string;
  key: string;
  sourceId: string;
}

interface Item {
  statId: string;
  reduced: Reduced;
  template: Template;
}

function textSourceOf(tier: PobTier): TextSource {
  return tier === "main" ? "pob-main" : tier === "other" ? "pob-other" : "pob-skill-specific";
}

export function buildModifiersFromData(data: ModifierData): ModifierSet {
  const commitOf = (id: string): string => {
    const c = data.commits.find((x) => x.sourceId === id);
    if (c === undefined) throw new Error(`The snapshot set has no source "${id}".`);
    return c.commit;
  };
  const ref = (sourceId: string, file: string, key: string): SourceRef => ({ sourceId, commit: commitOf(sourceId), file, key });

  // The templates of each stat ID, in file priority order. The first one is the chosen template.
  const templates = new Map<string, Template[]>();
  const pobIndexAll = new Set<string>();
  const pobIndexMain = new Set<string>();
  const addTemplate = (id: string, f: PobFile, e: PobEntry, text: string, pick: TextPick): void => {
    const list = templates.get(id) ?? [];
    list.push({ text: cleanTemplate(text), statCount: e.stats.length, textSource: textSourceOf(f.tier), pick, file: f.file, key: id, sourceId: POB });
    templates.set(id, list);
  };
  // Pass 1: the index entry of each file. An index entry with a text gives a template.
  for (const f of data.pobFiles) {
    for (const [id, key] of f.index) {
      pobIndexAll.add(id);
      if (f.tier === "main") pobIndexMain.add(id);
      const e = f.entries.get(key)!;
      const text = positiveVariant(e);
      if (text === null) continue;
      addTemplate(id, f, e, text, "index-entry");
    }
  }
  // Pass 2 (the text-read rule) applies to a stat ID with no template after pass 1.
  // Its index entry has no text in a file.
  // The stat ID takes the first entry of the same file that lists the stat ID and has a text.
  // The first entry is the one with the lowest entry number.
  // The files go in the priority order.
  // A stat ID that has a template from pass 1 does not change.
  const fixedIds = new Set<string>();
  for (const f of data.pobFiles) {
    let byStat: Map<string, PobEntry[]> | null = null;
    for (const id of f.index.keys()) {
      if (templates.has(id)) continue;
      if (byStat === null) {
        byStat = new Map();
        for (const e of [...f.entries.values()].sort((a, b) => Number(a.key) - Number(b.key))) {
          if (positiveVariant(e) === null) continue;
          for (const sid of new Set(e.stats)) byStat.set(sid, [...(byStat.get(sid) ?? []), e]);
        }
      }
      const found = byStat.get(id)?.[0];
      if (found === undefined) continue;
      addTemplate(id, f, found, positiveVariant(found)!, "first-entry-with-text");
      fixedIds.add(id);
    }
  }

  // The universe of stat IDs.
  const universe = new Set<string>([...data.mods.keys(), ...data.skills.keys(), ...pobIndexAll]);
  const ids = [...universe].sort(cmp);

  const items: Item[] = [];
  const unreduced: UnreducedStat[] = [];
  const noTemplate: NoTemplateStat[] = [];
  const failures: ReduceFailure[] = [];
  const rules: string[] = [];
  const chosen = new Map<string, Template>();
  let skillTextOnly = 0;
  const skillTextOnlyIds = new Set<string>();
  for (const id of ids) {
    let t: Template | undefined = templates.get(id)?.[0];
    if (t === undefined) {
      const st = data.skills.get(id)?.text ?? null;
      if (st !== null) {
        t = { text: st.template, statCount: st.multi ? 2 : 1, textSource: "skill-stat-text", pick: "skill-stat-text", file: F_SKILLS, key: st.skill, sourceId: REPOE };
        skillTextOnly++;
        skillTextOnlyIds.add(id);
      }
    }
    if (t === undefined) {
      noTemplate.push({
        statId: id,
        inMods: data.mods.has(id),
        inSkills: data.skills.has(id),
        inPobIndex: pobIndexAll.has(id),
        modTextAvailable: data.mods.get(id)?.textAvailable ?? false,
      });
      continue;
    }
    chosen.set(id, t);
    const r = reduceTemplate(t.text, t.statCount);
    if (r.ok) {
      items.push({ statId: id, reduced: r, template: t });
      rules.push(r.rule);
    } else {
      failures.push(r.failure);
      unreduced.push({ statId: id, failure: r.failure, template: t.text, textSource: t.textSource, file: t.file });
    }
  }

  // Core conflicts: a stat ID that two PoB files describe with different name cores.
  let coreConflicts = 0;
  for (const [, list] of templates) {
    if (list.length < 2) continue;
    const keys = new Set(
      list.map((t) => {
        const r = reduceTemplate(t.text, t.statCount);
        return r.ok ? `${r.core}\u0000${r.kind}\u0000${r.qualifier ?? ""}` : "(not cut)";
      }),
    );
    if (keys.size > 1) coreConflicts++;
  }

  // Group by name core.
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const g = groups.get(it.reduced.core) ?? [];
    g.push(it);
    groups.set(it.reduced.core, g);
  }
  const modifiers: ModifierObject[] = [];
  for (const core of [...groups.keys()].sort(cmp)) {
    const g = groups.get(core)!;
    const stats: ModifierStat[] = g
      .map((it): ModifierStat => {
        const qualifier = it.reduced.qualifier;
        return {
          statId: it.statId,
          kind: it.reduced.kind,
          direction: it.reduced.direction,
          scope: qualifier !== null ? "scoped" : it.statId.startsWith("local_") ? "local" : "global",
          qualifier,
          template: it.template.text,
          ...(it.reduced.aliasFrom !== null ? { aliasFrom: it.reduced.aliasFrom } : {}),
          textSource: it.template.textSource,
          textPick: it.template.pick,
          rule: it.reduced.rule,
          trigger: it.reduced.trigger,
          conditions: it.reduced.conditions,
          evidenceLevel: "main-source",
          groupingEvidence: "inferred",
          usedByMods: data.mods.get(it.statId)?.mods ?? 0,
          usedBySkills: data.skills.get(it.statId)?.skills ?? 0,
          source: ref(it.template.sourceId, it.template.file, it.template.key),
        };
      })
      .sort((a, b) => cmp(a.statId, b.statId));
    const nameFrom = g.filter((it) => it.reduced.qualifier === null).sort((a, b) => cmp(a.statId, b.statId))[0] ?? [...g].sort((a, b) => cmp(a.statId, b.statId))[0]!;
    const files = new Map<string, { sourceId: string; file: string }>();
    for (const s of stats) files.set(`${s.source.sourceId}\u0000${s.source.file}`, { sourceId: s.source.sourceId, file: s.source.file });
    modifiers.push({
      id: `modifier:${core}`,
      name: nameFrom.reduced.display,
      core,
      taken: isTakenCore(core),
      nameRule: MODIFIER_NAME_RULE,
      evidenceLevel: "main-source",
      groupingEvidence: "inferred",
      stats,
      sourceFiles: [...files.values()].sort((a, b) => cmp(a.sourceId, b.sourceId) || cmp(a.file, b.file)),
    });
  }
  unreduced.sort((a, b) => cmp(a.statId, b.statId));
  noTemplate.sort((a, b) => cmp(a.statId, b.statId));

  // ---- Summary ----
  const modIds = new Set(data.mods.keys());
  const skillIds = new Set(data.skills.keys());
  const hasPob = (id: string): boolean => templates.has(id);
  const countIn = (s: Set<string>, f: (id: string) => boolean): number => [...s].filter(f).length;
  const allEntries = modifiers.flatMap((m) => m.stats.map((s) => ({ m, s })));

  const mainFile = data.pobFiles.find((f) => f.tier === "main")!;
  const mainTemplate = (id: string): string | null => {
    const key = mainFile.index.get(id);
    if (key === undefined) return null;
    const text = positiveVariant(mainFile.entries.get(key)!);
    return text === null ? null : cleanTemplate(text);
  };
  const pobFilesSummary = data.pobFiles.map((f) => {
    let also = 0;
    let same = 0;
    let diff = 0;
    for (const [id, key] of f.index) {
      if (!mainFile.index.has(id)) continue;
      also++;
      if (f === mainFile) {
        same++;
        continue;
      }
      const text = positiveVariant(f.entries.get(key)!);
      if (text !== null && cleanTemplate(text) === mainTemplate(id)) same++;
      else diff++;
    }
    return {
      file: f.file,
      tier: f.tier,
      parent: f.parent,
      indexIds: f.index.size,
      entries: f.entries.size,
      idsAlsoInMain: also,
      idsNotInMain: f.index.size - also,
      sameTemplateAsMain: same,
      differentTemplateFromMain: diff,
    };
  });
  const idsInOtherNotMain = new Set<string>();
  for (const f of data.pobFiles) if (f.tier !== "main") for (const id of f.index.keys()) if (!mainFile.index.has(id)) idsInOtherNotMain.add(id);

  const several: { file: string; statId: string; entries: string[] }[] = [];
  for (const f of data.pobFiles) {
    const by = new Map<string, string[]>();
    for (const e of f.entries.values()) for (const s of new Set(e.stats)) by.set(s, [...(by.get(s) ?? []), e.key]);
    for (const [statId, list] of by) if (list.length > 1) several.push({ file: f.file, statId, entries: list.sort((a, b) => Number(a) - Number(b)) });
  }
  several.sort((a, b) => cmp(a.file, b.file) || cmp(a.statId, b.statId));

  // Mod domains.
  const byDomain = new Map<string, Set<string>>();
  for (const [id, e] of data.mods) for (const d of e.domains) byDomain.set(d, (byDomain.get(d) ?? new Set<string>()).add(id));
  const modDomains = [...byDomain.keys()].sort(cmp).map((domain) => {
    const set = byDomain.get(domain)!;
    const withT = countIn(set, (id) => hasPob(id));
    return { domain, statIds: set.size, withTemplate: withT, withoutTemplate: set.size - withT };
  });

  // Ambiguity.
  const unscopedOf = (m: ModifierObject): ModifierStat[] => m.stats.filter((s) => s.scope !== "scoped");
  const localGlobalDiff: string[] = [];
  let localAndGlobal = 0;
  let severalOfOneKind = 0;
  let severalKinds = 0;
  const incAndChance: string[] = [];
  for (const m of modifiers) {
    const u = unscopedOf(m);
    if (u.some((s) => s.scope === "local") && u.some((s) => s.scope === "global")) {
      localAndGlobal++;
      const differs = STAT_KINDS.some((k) => {
        const l = u.filter((s) => s.kind === k && s.scope === "local").map((s) => s.template);
        const g = u.filter((s) => s.kind === k && s.scope === "global").map((s) => s.template);
        return l.length > 0 && g.length > 0 && !l.some((x) => g.includes(x));
      });
      if (differs) localGlobalDiff.push(m.core);
    }
    if (STAT_KINDS.some((k) => u.filter((s) => s.kind === k && s.scope === "global").length > 1)) severalOfOneKind++;
    if (new Set(u.map((s) => s.kind)).size > 1) severalKinds++;
    // An INC stat and a CHANCE stat of one core: two stat kinds in one object. They are never one entry.
    if (m.stats.some((s) => s.kind === "INC") && m.stats.some((s) => s.kind === "CHANCE")) incAndChance.push(m.core);
  }
  const coreSet = new Set(modifiers.map((m) => m.core));
  const twinOf = (core: string): string => core.replace(/\s+taken(\s.*)?$/, "").trim();
  const takenTwins = modifiers.filter((m) => m.taken && twinOf(m.core) !== "" && twinOf(m.core) !== m.core && coreSet.has(twinOf(m.core))).map((m) => m.core);

  // Triggers. The plain "on Hit" form (no conditions, no qualifier) is the only on-hit form that leaves a stat unscoped.
  const unscopedChance = allEntries.filter((e) => e.s.kind === "CHANCE" && e.s.scope !== "scoped");
  const onHitAndUnspecified: string[] = [];
  const onHitAndUnspecifiedUnscoped: string[] = [];
  for (const m of modifiers) {
    const c = m.stats.filter((x) => x.kind === "CHANCE");
    if (c.some((x) => x.trigger === "on-hit") && c.some((x) => x.trigger === "unspecified")) onHitAndUnspecified.push(m.core);
    const u = c.filter((x) => x.scope !== "scoped");
    if (u.some((x) => x.trigger === "on-hit") && u.some((x) => x.trigger === "unspecified")) onHitAndUnspecifiedUnscoped.push(m.core);
  }
  const triggers: ModifierSet["summary"]["triggers"] = {
    byTrigger: countList(allEntries.map((e) => e.s.trigger)),
    unspecifiedByKind: countList(allEntries.filter((e) => e.s.trigger === "unspecified").map((e) => e.s.kind)),
    chanceUnscopedUnspecified: unscopedChance.filter((e) => e.s.trigger === "unspecified").length,
    chanceUnscopedOnHit: unscopedChance.filter((e) => e.s.trigger === "on-hit").length,
    plainOnHitByKind: countList(allEntries.filter((e) => e.s.trigger === "on-hit" && e.s.conditions.length === 0 && e.s.qualifier === null).map((e) => e.s.kind)),
    coresWithOnHitAndUnspecified: onHitAndUnspecified,
    coresWithOnHitAndUnspecifiedUnscoped: onHitAndUnspecifiedUnscoped,
  };

  // The text-read rule and the stat IDs with several texts.
  const fixedList = [...fixedIds];
  const idsWithDifferentTexts = [...templates.values()].filter((l) => new Set(l.map((t) => t.text)).size > 1).length;
  const statIdsReduced = new Set(allEntries.map((e) => e.s.statId));
  const textRead: ModifierSet["summary"]["textRead"] = {
    idsFixedByFirstEntryWithText: fixedList.length,
    fixedPreviouslyNoTemplate: fixedList.filter((id) => (data.skills.get(id)?.text ?? null) === null).length,
    fixedPreviouslySkillTextOnly: fixedList.filter((id) => (data.skills.get(id)?.text ?? null) !== null).length,
    fixedReduced: fixedList.filter((id) => statIdsReduced.has(id)).length,
    idsWithDifferentTextsInFiles: idsWithDifferentTexts,
  };

  // SkillStatMap cross-check.
  const ours = new Map<string, { core: string; kind: StatKind; words: string[] }>();
  for (const { m, s } of allEntries) ours.set(s.statId, { core: m.core, kind: s.kind, words: nameWords(`${m.core} ${s.qualifier ?? ""}`) });
  let withOurs = 0;
  let comparable = 0;
  let nameAgree = 0;
  let nameDisagree = 0;
  let kindAgree = 0;
  let kindDisagree = 0;
  let severalMods = 0;
  const disagreements: ModifierSet["summary"]["skillStatMapCheck"]["disagreements"] = [];
  // Only the SkillStatMap types INC, MORE and BASE are comparable. Other types (LIST, FLAG, OVERRIDE) wrap data, so their name is no stat name.
  // BASE is an added amount. It agrees with FLAT and with CHANCE (a chance is a base amount of a percent). This is an assumption.
  const KIND_OF_SSM: Record<string, StatKind[]> = { INC: ["INC"], MORE: ["MORE"], BASE: ["FLAT", "CHANCE"] };
  for (const [id, mods] of data.ssm) {
    if (mods.length > 1) severalMods++;
    const o = ours.get(id);
    const first = mods[0];
    if (o === undefined || first === undefined) continue;
    withOurs++;
    const ssmKind = KIND_OF_SSM[first.type];
    if (ssmKind === undefined) continue;
    comparable++;
    const words = nameWords(first.name);
    const nAgree = words.length > 0 && words.every((w) => o.words.some((c) => wordMatches(w, c)));
    const kAgree = ssmKind.includes(o.kind);
    if (nAgree) nameAgree++;
    else nameDisagree++;
    if (kAgree) kindAgree++;
    else kindDisagree++;
    if (!nAgree || !kAgree) disagreements.push({ statId: id, core: o.core, kind: o.kind, ssmName: first.name, ssmType: first.type, ssmFlags: first.flags, nameAgree: nAgree, kindAgree: kAgree });
  }

  // Skill tree check.
  let treeCheck: ModifierSet["summary"]["skillTreeCheck"];
  if (data.treeLines === null) {
    treeCheck = { file: `${GGG} ${F_TREE}`, measured: false, lines: 0, matched: 0, unmatchedSample: [] };
  } else {
    const known = new Set<string>();
    for (const f of data.pobFiles) {
      for (const e of f.entries.values()) {
        for (const v of e.variants) {
          known.add(comparableLine(v.text));
          for (const line of v.text.split("\n")) known.add(comparableLine(line));
        }
      }
    }
    let lines = 0;
    let matched = 0;
    const unmatched: string[] = [];
    for (const raw of data.treeLines) {
      for (const part of raw.split("\n")) {
        if (part.trim() === "") continue;
        lines++;
        if (known.has(comparableLine(part))) matched++;
        else if (unmatched.length < SAMPLE) unmatched.push(stripMarkup(part).trim());
      }
    }
    treeCheck = { file: `${GGG} ${F_TREE}`, measured: true, lines, matched, unmatchedSample: unmatched };
  }

  const statIds = {
    mods: modIds.size,
    skills: skillIds.size,
    pobIndexMain: pobIndexMain.size,
    pobIndexAllFiles: pobIndexAll.size,
    union: universe.size,
    modsWithPobTemplate: countIn(modIds, hasPob),
    modsWithPobMainTemplate: countIn(modIds, (id) => mainTemplate(id) !== null),
    skillsWithPobTemplate: countIn(skillIds, hasPob),
    skillsWithPobMainTemplate: countIn(skillIds, (id) => mainTemplate(id) !== null),
    skillsWithSkillTextOnly: countIn(skillIds, (id) => skillTextOnlyIds.has(id)),
    unionWithPobTemplate: countIn(universe, hasPob),
    unionWithSkillTextOnly: skillTextOnly,
    unionWithNoTemplate: noTemplate.length,
    noTemplateModsOnly: noTemplate.filter((n) => n.inMods && !n.inSkills).length,
    noTemplateSkillsOnly: noTemplate.filter((n) => !n.inMods && n.inSkills).length,
    noTemplateBoth: noTemplate.filter((n) => n.inMods && n.inSkills).length,
    noTemplateModTextAvailable: noTemplate.filter((n) => n.modTextAvailable).length,
    skillStatEntriesWithoutId: data.skillStatEntriesWithoutId,
  };

  const result: ModifierSet = {
    schemaVersion: MODIFIERS_SCHEMA_VERSION,
    patch: data.patch,
    hasUnverifiedPatch: data.hasUnverifiedPatch,
    sources: data.commits,
    nameRule: MODIFIER_NAME_RULE,
    modifiers,
    unreduced,
    noTemplate,
    summary: {
      counts: {
        modifiers: modifiers.length,
        modifiersTaken: modifiers.filter((m) => m.taken).length,
        modifiersOnlyScoped: modifiers.filter((m) => unscopedOf(m).length === 0).length,
        statEntries: allEntries.length,
        statEntriesByKind: countList(allEntries.map((e) => e.s.kind)),
        statEntriesByDirection: countList(allEntries.map((e) => `${e.s.kind} ${e.s.direction}`)),
        statEntriesByScope: countList(allEntries.map((e) => e.s.scope)),
        statEntriesByTextSource: countList(allEntries.map((e) => e.s.textSource)),
        unreduced: unreduced.length,
        noTemplate: noTemplate.length,
      },
      statIds,
      modDomains,
      pobFiles: pobFilesSummary,
      pobFileTotals: {
        files: data.pobFiles.length,
        main: data.pobFiles.filter((f) => f.tier === "main").length,
        other: data.pobFiles.filter((f) => f.tier === "other").length,
        skillSpecific: data.pobFiles.filter((f) => f.tier === "skill-specific").length,
        idsInOtherFilesNotInMain: idsInOtherNotMain.size,
      },
      idsInSeveralEntries: several,
      coreConflicts,
      reduction: {
        templates: chosen.size,
        reduced: items.length,
        failures: countList(failures),
        byRule: countList(rules),
        chanceToNotReduced: countList(unreduced.filter((u) => /\bchance to\b/i.test(u.template)).map((u) => u.failure)),
        otherFormOtherChance: unreduced.filter((u) => u.failure === "other-form" && /chance/i.test(u.template) && !/\bchance to\b/i.test(u.template)).length,
      },
      ambiguity: {
        coresWithLocalAndGlobal: localAndGlobal,
        coresWithLocalAndGlobalDifferentText: localGlobalDiff,
        coresWithSeveralUnscopedIdsOfOneKind: severalOfOneKind,
        coresWithSeveralKinds: severalKinds,
        coresWithIncAndChance: incAndChance,
        takenCoresWithOffenceTwin: takenTwins,
        takenCores: modifiers.filter((m) => m.taken).length,
      },
      aliases: CORE_ALIASES.map((a) => {
        const used = allEntries.filter((e) => e.s.aliasFrom === a.from).map((e) => e.s.statId).sort(cmp);
        return { ...a, statEntries: used.length, statIds: used };
      }),
      triggers,
      textRead,
      skillStatMapCheck: {
        file: `${POB} ${F_SSM}`,
        statIds: data.ssm.size,
        statIdsWithOurEntry: withOurs,
        statIdsWithoutOurEntry: data.ssm.size - withOurs,
        comparable,
        notComparable: withOurs - comparable,
        nameAgree,
        nameDisagree,
        kindAgree,
        kindDisagree,
        idsWithSeveralMods: severalMods,
        disagreements,
      },
      skillTreeCheck: treeCheck,
      strictJson: data.strictJson,
    },
  };
  // Check the result against the schema before it leaves this function.
  return modifierSet.parse(result);
}

export function buildModifiers(set: LoadedSnapshotSet): ModifierSet {
  return buildModifiersFromData(readModifierData(set));
}

export interface LoadModifiersOptions extends LoadSetOptions {
  /** Path of the set file. Default: data/snapshot-set.json. */
  setPath?: string;
}

/** Load the snapshot set (patch rules of D-035 apply) and build the modifier objects. */
export function loadModifiers(opts: LoadModifiersOptions = {}): ModifierSet {
  const { setPath, ...loadOpts } = opts;
  return buildModifiers(loadSnapshotSet(readSnapshotSetFile(setPath), loadOpts));
}
