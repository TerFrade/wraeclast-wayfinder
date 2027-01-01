// The adapter for Path of Building (PoB): one setup in, one result out (decisions 6 and 7 of docs/phases/04.6-brief.md).
// The website and the game rules must not import this folder.

import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { POB_COMMIT } from "./engine-files.js";
import type { Engine } from "./engine.js";
import type { GemRecord, SkillRecord } from "./expected.js";
import { ADAPTER_VERSION, OUTPUT_VERSION, setupInput, setupResult, setupValues, type SetupInput, type SetupResult, type SetupValues } from "./format.js";
import { checkFileSkills, checkLostPassives, checkParts, checkSkillText, checkStats, checkSupport, checkTexts, expectedCost, noFindings, REVIEWED_LIST, type Findings, type PobStat, type PobText, type ReviewedList } from "./left-out.js";
import { readBaseItems } from "./setups.js";
import { DERIVED_SETTINGS, FIXED_SETTINGS, INPUT_SETTINGS, type SettingValue } from "./settings.js";

/** The answer of the methods "calculate", "calculateBuildFile" and "calculateXml" of engine.lua. JSON has no entry for a missing value. */
interface PobAnswer {
  skillId: string;
  gemLevel: number;
  statSet: string;
  disabled?: string;
  supports: string[];
  class: string;
  characterLevel: number;
  treeVersion: string;
  passives: string[];
  weapon?: { id: string; quality: number; rarity: string };
  version: string;
  /** An area is only a length here. */
  values: Partial<Record<keyof SetupValues, unknown>>;
  stats: PobStat[];
  texts: PobText[];
  settings: { name: string; value: SettingValue; shown: boolean }[];
  off: string[];
}

/** What PoB reads and does not read from a .build file. */
export interface FileImport {
  ascendancy: string;
  /** The group that PoB calculates. supports: the skill IDs of its supports. */
  selected: { level: number; supports: string[] };
  /** Each skill with the level, the quality and the number of supports that PoB uses. */
  groups: { skillId: string; level: number; quality: number; supports: number }[];
  items: string[];
  unknownGems: string[];
  unknownPassives: string[];
  disconnectedPassives: string[];
  wrongAttributes: string[];
}

/** What PoB does with an exported PoB file. */
export interface XmlImport {
  ascendancy: string;
  selected: FileImport["selected"];
  groups: FileImport["groups"];
  /** Each skill in the active skill set of the file, and no supports. known: PoB has this skill. */
  skills: { skillId: string; known: boolean; enabled: boolean }[];
  /** The passives of the active tree in the file that PoB does not allocate. A quest reward that an option switches off is not in this list. */
  unknownPassives: string[];
  disconnectedPassives: string[];
  /** Each passive with a choice that PoB does not use, or with no choice in the file. */
  wrongAttributes: string[];
  /** Each item of the file. used: it is in the calculation. not active: PoB has it in its slot, but the calculation does not use it. lost: PoB does not equip it. */
  items: { slot: string; item: string; state: "used" | "not active" | "lost" }[];
  /** The quest rewards that the passive tree of the file already has. PoB counts them with no extra line. */
  questRewards: { name: string; lines: string[] }[];
}
export interface XmlOptions {
  /** Slots that get a different name in memory. The file does not change. */
  renameSlots?: readonly { from: string; to: string }[];
  /** Switches off the quest rewards of the tree, to show their effect. */
  withoutQuestRewards?: boolean;
}

interface Part {
  gemId: string;
  skillId: string;
  skill: SkillRecord;
  /** The other stat sets and the other granted skills. */
  otherParts: string[];
}

/** The parts of a .build file that the result checks. The game writes markup such as "<b>{text}" in the item texts. */
interface BuildFile {
  passives?: { id: string; additional_text?: string }[];
  skills: { id: string; additional_text?: string }[];
  inventory_slots?: { inventory_id: string; additional_text?: string }[];
}

/** The format permits a plain ID in place of an object. PoB and all checks get the object, so no check can miss a plain ID. */
function parseBuildFile(text: string): BuildFile {
  const file = JSON.parse(text) as BuildFile;
  const objects = <T extends { id: string }>(list: readonly (T | string)[]) => list.map((entry) => (typeof entry === "string" ? { id: entry } : entry));
  return { ...file, skills: objects(file.skills), ...(file.passives === undefined ? {} : { passives: objects(file.passives) }) };
}

const costMultiplier = ({ skill }: Part): number => skill.static?.cost_multiplier ?? 100;
const plainName = (text = "no name"): string => text.split("\n\n")[0]!.replaceAll(/<[^<>]*>\{|[{}]/g, "").replaceAll("\n", ", ");

/** These values do not depend on the skill. */
const CHARACTER_VALUES: readonly string[] = ["life", "mana", "manaRegen", "energyShield", "resistances", "resistancesBeforeCap", "maximumHit"];
const TABLES: readonly string[] = ["hit", "resistances", "resistancesBeforeCap", "maximumHit"];
/** The stat of our pinned data for each length of the area. */
const AREA_STATS: Readonly<Record<string, string>> = { primaryArea: "active_skill_base_area_of_effect_radius", secondaryArea: "active_skill_base_secondary_area_of_effect_radius" };

/** The name of a length in the text of the skill, for example "Orb radius" from "Orb radius is 3.6 metres". null: the pinned data has no such text. */
export function areaMeaning(skill: SkillRecord, gemLevel: number, stat: string): string | null {
  const set = skill.stat_sets[0];
  const texts = { ...set?.static.stat_text, ...set?.per_level[String(gemLevel)]?.stat_text };
  return texts[stat]?.match(/^(.+) is [\d.]+ metres?$/)?.[1] ?? null;
}

/** The values of the setup with one more passive node. unread: the lines of the node that PoB does not read completely. */
export interface AddedPassive {
  id: number;
  name: string;
  unread: string[];
  values: SetupValues;
}

export interface Adapter {
  calculate: (input: SetupInput) => Promise<SetupResult>;
  /** Adds each passive node alone to the same setup. It is only for the check of the passive tree (docs/phases/04.2b-brief.md, task 6), so it gives an error and not a partial result. */
  comparePassives: (input: SetupInput, nodeIds: readonly number[]) => Promise<{ before: SetupValues; nodes: AddedPassive[] }>;
  /** Reads the passives and the skills of a .build file with the import of PoB. The input gives the skill to calculate, its supports for the report, and all other values. */
  calculateBuildFile: (input: SetupInput, file: string) => Promise<{ result: SetupResult; imported: FileImport | null }>;
  /** Loads an exported PoB file with its items, jewels and passives. The input gives the skill to calculate, the enemy, the resistance penalty and the extra lines. */
  calculateXml: (input: SetupInput, file: string, options?: XmlOptions) => Promise<{ result: SetupResult; imported: XmlImport | null }>;
}

/** The tree version in engine.lua. */
const TREE_VERSION = "1_0";

const TREE_ASSUMPTION = `The passive tree has the PoB version ${TREE_VERSION}.`;
/** The assumptions for each kind of input. */
const SETUP_ASSUMPTIONS: readonly string[] = [
  "The setup has no passive skills, no ascendancy and no quest rewards of PoB. The fixed rewards are extra lines.",
  "A normal weapon has no quality and no modifiers. An implicit modifier has the middle value.",
  "Each gem has no quality. Each support has level 1.",
];
const BUILD_FILE_ASSUMPTIONS: readonly string[] = ["The passives, the ascendancy and the gems come from the build file. PoB reads no items from it."];
const XML_ASSUMPTIONS: readonly string[] = [
  "The passives, the ascendancy, the gems, the items and the jewels come from the exported PoB file. The quest rewards in its passive tree count.",
  "A flask or a charm is not active.",
  "With two weapons, the values of one hit are for the first weapon. The damage each second counts both weapons.",
];
const GENERAL_ASSUMPTIONS: readonly string[] = [
  TREE_ASSUMPTION,
  "The damage counts one hit on one enemy for each use.",
  "PoB does not check the attributes that a gem or a weapon needs.",
];

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\nstack traceback")[0]!;

/** Lua gives an empty table as a list, and it leaves out a value that does not exist. */
function readValues({ values: raw, disabled }: PobAnswer, skill: SkillRecord, gemLevel: number): SetupValues {
  const table = (entry: unknown): unknown => (Array.isArray(entry) && entry.length === 0 ? {} : entry);
  return setupValues.parse(
    Object.fromEntries(
      Object.keys(setupValues.shape).map((name) => {
        // PoB gives 0 for some values of a skill that it does not calculate. That is no result.
        const entry = disabled === undefined || CHARACTER_VALUES.includes(name) ? raw[name as keyof SetupValues] : undefined;
        // An empty hit of a skill that PoB does not calculate would look like "no damage".
        if (name === "hit" && disabled !== undefined) return [name, null];
        const areaStat = AREA_STATS[name];
        if (areaStat !== undefined && entry !== undefined) return [name, { metres: entry, meaning: areaMeaning(skill, gemLevel, areaStat) }];
        return [name, TABLES.includes(name) ? table(entry ?? {}) : (entry ?? null)];
      }),
    ),
  );
}

export function createAdapter(set: LoadedSnapshotSet, engine: Pick<Engine, "request">, list: ReviewedList = REVIEWED_LIST): Adapter {
  const gems = readSnapshotJson(set, "repoe-poe2", "data/skill_gems.json") as Record<string, GemRecord>;
  const skills = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, Part["skill"] & { is_support?: boolean }>;
  const items = readBaseItems(set);

  const part = (gemId: string, isSupport: boolean): Part => {
    const granted = Object.hasOwn(gems, gemId) ? (gems[gemId]?.grants_skills ?? []) : [];
    const [skillId] = granted;
    const skill = skillId === undefined ? undefined : skills[skillId];
    if (skillId === undefined || skill === undefined) throw new Error(`Unknown ID: ${gemId}. The pinned game data has no such ${isSupport ? "support" : "skill"}.`);
    if ((skill.is_support === true) !== isSupport) throw new Error(`${gemId} is not a ${isSupport ? "support" : "skill"}.`);
    return { gemId, skillId, skill, otherParts: [...skill.stat_sets.slice(1).map(({ id }, index) => id ?? `${skillId} part ${index + 2}`), ...granted.slice(1)] };
  };

  const result = (input: SetupInput, answer: PobAnswer | null, assumptions: readonly string[], rest: Pick<SetupResult, "state" | "values" | "problem"> & Findings): SetupResult =>
    setupResult.parse({
      version: OUTPUT_VERSION,
      input,
      ...rest,
      assumptions: {
        general: [...GENERAL_ASSUMPTIONS, ...assumptions, ...(answer === null ? [] : [`The values are for the part "${answer.statSet}" of the skill, and not for its other parts.`])],
        settings: (answer?.settings ?? []).map(({ name, value, shown }) => ({ name, value, applies: shown })),
        off: answer?.off ?? [],
      },
      versions: {
        adapter: ADAPTER_VERSION,
        pobCommit: POB_COMMIT,
        pobVersion: answer?.version ?? null,
        gameData: { patch: set.patch, sources: Object.fromEntries(set.sources.map(({ sourceId, commit }) => [sourceId, commit])) },
      },
    });

  const prepare = (raw: SetupInput): { input: SetupInput; skill: Part; supports: Part[] } => {
    const input = setupInput.parse(raw);
    if (input.weapon !== null && !Object.hasOwn(items, input.weapon)) throw new Error(`Unknown ID: ${input.weapon}. The pinned game data has no such weapon base.`);
    return { input, skill: part(input.skill.id, false), supports: input.skill.supports.map((id) => part(id, true)) };
  };

  /** file: the text of a file, and the options for it. ownItems: the file has its own items. */
  const ask = async (method: string, input: SetupInput, skill: Part, supports: readonly Part[], extra: Record<string, SettingValue> = {}, file?: { text: string; ownItems: boolean; options?: XmlOptions & { without?: string } }, nodeIds?: readonly number[]): Promise<PobAnswer> => {
    const answer = (await engine.request(method, {
      characterClass: input.characterClass,
      characterLevel: input.characterLevel,
      gems: [{ id: skill.gemId, skillId: skill.skillId, level: input.skill.gemLevel }, ...supports.map(({ gemId, skillId }) => ({ id: gemId, skillId, level: 1 }))],
      weapon: input.weapon,
      modifierLines: input.modifierLines,
      settings: { ...FIXED_SETTINGS, enemyIsBoss: input.enemy.type, enemyLevel: input.enemy.level, resistancePenalty: input.resistancePenalty, ...extra },
      ...(file === undefined ? {} : { file: file.text, skillId: skill.skillId, ...file.options }),
      ...(nodeIds === undefined ? {} : { nodeIds }),
    })) as PobAnswer;
    // PoB must calculate the setup that we asked for, with settings that we know.
    const wrong = (what: string, value: unknown, expected: unknown): void => {
      if (value !== expected) throw new Error(`PoB uses ${what} ${String(value)}, and not ${String(expected)}.`);
    };
    wrong("the skill", answer.skillId, skill.skillId);
    wrong("the passive tree", answer.treeVersion, TREE_VERSION);
    wrong("the class", answer.class, input.characterClass);
    wrong("the character level", answer.characterLevel, input.characterLevel);
    wrong("the weapon", answer.weapon?.id ?? null, input.weapon);
    if (answer.weapon !== undefined && file?.ownItems !== true) {
      wrong("the weapon quality", answer.weapon.quality, 0);
      wrong("the weapon rarity", answer.weapon.rarity, "NORMAL");
    }
    for (const { name, value } of answer.settings) {
      if (Object.hasOwn(FIXED_SETTINGS, name)) wrong(`the setting ${name}`, value, extra[name] ?? FIXED_SETTINGS[name]);
      else if (![...INPUT_SETTINGS, ...DERIVED_SETTINGS, ...Object.keys(extra)].includes(name)) throw new Error(`PoB uses the setting ${name} = ${value}. It is not in settings.ts.`);
    }
    if (file === undefined) {
      wrong("the gem level", answer.gemLevel, input.skill.gemLevel);
      wrong("the number of passive skills", answer.passives.length, 1);
    }
    return answer;
  };

  /** Compares all supports of the group. A support that PoB does not use with the skill is in the group, and checkAnswer names it. */
  const checkSupports = (selected: FileImport["selected"], supports: readonly Part[]): void => {
    const list = (ids: readonly string[]): string => [...ids].sort().join(", ") || "no supports";
    const [inFile, inInput] = [list(selected.supports), list(supports.map(({ skillId }) => skillId))];
    if (inFile !== inInput) throw new Error(`The skill has different supports. In PoB: ${inFile}. In the input: ${inInput}.`);
  };

  const checkAnswer = (findings: Findings, answer: PobAnswer, skill: Part, supports: readonly Part[]): void => {
    if (answer.disabled !== undefined) findings.leftOut.push({ check: 4, source: skill.skillId, effect: "all damage of the skill", answer: "missing", reason: `PoB does not calculate the skill: ${answer.disabled}.` });
    for (const { skillId } of supports) {
      if (!answer.supports.includes(skillId)) findings.leftOut.push({ check: 3, source: skillId, effect: "all effects of the support", answer: "missing", reason: "PoB does not use this support with the skill." });
    }
    checkStats(findings, answer.stats, list);
    checkTexts(findings, answer.texts);
    checkSkillText(findings, skill.skillId, list);
    for (const { skillId, otherParts } of [skill, ...supports]) checkParts(findings, skillId, otherParts, list);
  };

  const finish = (input: SetupInput, answer: PobAnswer, skill: Part, assumptions: readonly string[], findings: Findings): SetupResult => {
    const values = readValues(answer, skill.skill, input.skill.gemLevel);
    if (answer.disabled === undefined && values.averageHit === null) return result(input, answer, assumptions, { state: "not_evaluated", values: null, problem: "PoB gives no value for the average hit.", ...noFindings() });
    return result(input, answer, assumptions, { state: findings.leftOut.length === 0 ? "complete" : "partial", values, problem: null, ...findings });
  };
  const failed = (input: SetupInput, assumptions: readonly string[], error: unknown): SetupResult => result(input, null, assumptions, { state: "not_evaluated", values: null, problem: message(error), ...noFindings() });

  return {
    calculate: async (raw) => {
      const { input, skill, supports } = prepare(raw);
      const read = (answer: PobAnswer): SetupValues => readValues(answer, skill.skill, input.skill.gemLevel);
      try {
        const answer = await ask("calculate", input, skill, supports);
        const findings = noFindings();
        checkAnswer(findings, answer, skill, supports);
        const after = read(answer);
        const costs = skill.skill.per_level[String(input.skill.gemLevel)]?.costs;
        const baseCost = costs?.Mana ?? (costs?.ManaPerMinute === undefined ? null : costs.ManaPerMinute / 60);
        const cost = baseCost === null ? null : expectedCost(baseCost, supports.map((support) => ({ id: support.gemId, costMultiplier: costMultiplier(support) })), list);
        for (const support of supports) {
          const others = supports.filter((other) => other !== support);
          await checkSupport(
            findings,
            {
              supportId: support.gemId,
              costMultiplier: costMultiplier(support),
              cost,
              before: read(await ask("calculate", input, skill, others)),
              after,
              withSetting: async ([name, value]) => read(await ask("calculate", input, skill, supports, { [name]: value })),
            },
            list,
          );
        }
        return finish(input, answer, skill, SETUP_ASSUMPTIONS, findings);
      } catch (error) {
        return failed(input, SETUP_ASSUMPTIONS, error);
      }
    },
    comparePassives: async (raw, nodeIds) => {
      const { input, skill, supports } = prepare(raw);
      const answer = (await ask("comparePassives", input, skill, supports, {}, undefined, nodeIds)) as PobAnswer & { nodes: (Omit<AddedPassive, "values" | "unread"> & { unread: unknown; values: PobAnswer["values"] })[] };
      if (answer.disabled !== undefined) throw new Error(`PoB does not calculate the skill: ${answer.disabled}.`);
      const read = (values: PobAnswer["values"]): SetupValues => readValues({ ...answer, values }, skill.skill, input.skill.gemLevel);
      // Lua gives an empty list and an empty table the same form.
      return { before: read(answer.values), nodes: answer.nodes.map(({ unread, values, ...node }) => ({ ...node, unread: Array.isArray(unread) ? (unread as string[]) : [], values: read(values) })) };
    },
    calculateBuildFile: async (raw, file) => {
      const { input, skill, supports } = prepare(raw);
      try {
        const build = parseBuildFile(file);
        const answer = (await ask("calculateBuildFile", input, skill, [], {}, { text: JSON.stringify(build), ownItems: false })) as PobAnswer & { import: FileImport };
        checkSupports(answer.import.selected, supports);
        const findings = noFindings();
        checkAnswer(findings, answer, skill, supports);
        const { skills: fileSkills, inventory_slots: fileItems = [] } = build;
        const notRead = (source: string, effect: string, reason: string): void => void findings.leftOut.push({ check: 2, source, effect, answer: "missing", reason });
        for (const { inventory_id, additional_text } of fileItems) notRead(`file item ${inventory_id}`, plainName(additional_text), "PoB does not read the items of a .build file.");
        checkLostPassives(findings, answer.import);
        checkFileSkills(
          findings,
          skill.gemId,
          fileSkills.map(({ id, additional_text }) => {
            const skillId = gems[id]?.grants_skills?.[0];
            const group = skillId === undefined ? undefined : answer.import.groups.find((other) => other.skillId === skillId);
            // With no text in the file, PoB uses its own level.
            const text = additional_text ?? (id === skill.gemId && group?.level !== input.skill.gemLevel ? `Level ${input.skill.gemLevel}` : undefined);
            const missingText = group === undefined || text === undefined ? undefined : { effect: text, reason: `PoB does not read this text. It uses level ${group.level} and quality ${group.quality}.` };
            // A .build file has no skill that is off.
            return { id, known: group !== undefined, enabled: true, missingText };
          }),
        );
        // An unknown skill already has an entry.
        for (const id of new Set(answer.import.unknownGems)) if (!fileSkills.some((other) => other.id === id)) notRead(`file gem ${id}`, "all effects of the gem", "PoB does not know this gem.");
        // Check 3 needs a setup without the support. A file has all its supports.
        for (const { gemId } of supports) findings.leftOut.push({ check: 3, source: gemId, effect: "the text of the support", answer: "not known", reason: "Nobody compared the values with and without this support." });
        return { result: finish(input, answer, skill, BUILD_FILE_ASSUMPTIONS, findings), imported: answer.import };
      } catch (error) {
        return { result: failed(input, BUILD_FILE_ASSUMPTIONS, error), imported: null };
      }
    },
    calculateXml: async (raw, file, options = {}) => {
      const { input, skill, supports } = prepare(raw);
      const calculate = async (extra: Record<string, SettingValue> = {}, without?: string): Promise<PobAnswer & { import: XmlImport }> =>
        (await ask("calculateXml", input, skill, [], extra, { text: file, ownItems: true, options: { ...options, ...(without === undefined ? {} : { without }) } })) as PobAnswer & { import: XmlImport };
      const read = (answer: PobAnswer): SetupValues => readValues(answer, skill.skill, input.skill.gemLevel);
      try {
        const answer = await calculate();
        const imported = answer.import;
        if (imported.selected.level !== input.skill.gemLevel) throw new Error(`The file has gem level ${imported.selected.level}, and the input has ${input.skill.gemLevel}.`);
        checkSupports(imported.selected, supports);
        const findings = noFindings();
        checkAnswer(findings, answer, skill, supports);
        for (const { slot, item, state } of imported.items) {
          const found = { check: 2 as const, source: `file item ${slot}`, effect: item };
          if (state === "lost") findings.leftOut.push({ ...found, answer: "missing", reason: "PoB does not equip this item, and it gives no error." });
          if (state === "not active") findings.accepted.push({ ...found, answer: "off", basis: "PoB source", reason: "PoB has the item in its slot, but the item is not active in the file." });
        }
        checkLostPassives(findings, imported);
        checkFileSkills(findings, skill.skillId, imported.skills.map(({ skillId, ...rest }) => ({ id: skillId, ...rest })));
        for (const support of supports) {
          const run = { supportId: support.gemId, costMultiplier: costMultiplier(support), cost: null, before: read(await calculate({}, support.skillId)), after: read(answer) };
          await checkSupport(findings, { ...run, withSetting: async ([name, value]) => read(await calculate({ [name]: value })) }, list);
        }
        return { result: finish(input, answer, skill, XML_ASSUMPTIONS, findings), imported };
      } catch (error) {
        return { result: failed(input, XML_ASSUMPTIONS, error), imported: null };
      }
    },
  };
}

/** Keeps each answer. A trial asks for many setups more than one time, for example the setup without a support. */
export function rememberAnswers(engine: Pick<Engine, "request">): Pick<Engine, "request"> {
  const answers = new Map<string, Promise<unknown>>();
  return {
    request: (method, input) => {
      const key = JSON.stringify([method, input]);
      const answer = answers.get(key) ?? engine.request(method, input);
      answers.set(key, answer);
      return answer;
    },
  };
}
