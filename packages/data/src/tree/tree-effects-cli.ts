// Command line: which lines of the passive tree work for a build, and why (phase 4.2B, task 5).
//   tsx src/tree/tree-effects-cli.ts [--allow-unverified]                       the numbers for the four builds of the report
//   ... --node "<name>" [--node "<name>"]                                       the full answers of these nodes for each build
//   ... --skill "<name>" [--class <name>] [--ascendancy <ID>] [--weapon <ID>] [--off-hand <ID>] [--other "<skill>"] [--main-defence <name>] [--second-defence <name>] [--prefer "<name>"] [--lock <node ID>]
// The command prints no strength. An answer "possible" is not "works".
// The skills outside the build are in the order of their names, without the skills of a different ascendancy. The page gives its own order (decision 21).
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { compareSkills } from "../name-order.js";
import { exclusiveSources } from "../preview/character.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { loadTree } from "./load.js";
import { loadEffects, type EffectsData } from "./load-effects.js";
import { matchTree, type AnswerId, type LineAnswer, type NodeAnswer, type TreeBuild, type TreeMatch, type WayGroup } from "./match.js";
import type { TreeData } from "./schema.js";
import type { Defence } from "./states.js";
import { passiveTree, type TreeNode } from "./tree.js";

export interface ReportBuild extends TreeBuild {
  title: string;
  className: string;
  ascendancyId: string | null;
  locks: readonly number[];
}

const build = (title: string, className: string, ascendancyId: string, mainSkill: string, main: string): ReportBuild =>
  ({ title, className, ascendancyId, mainSkill, otherSkills: [], set: { main, offHand: null }, mainDefence: null, secondDefence: null, preferences: [], locks: [] });

/** The four builds of task 5. */
export const REPORT_BUILDS: readonly ReportBuild[] = [
  build("Spark", "Sorceress", "Sorceress1", "Metadata/Items/Gems/SkillGemSpark", "Wand"),
  build("Shadow Assault", "Shadow", "Shadow1", "Metadata/Items/Gem/SkillGemShadowAssault", "Dagger"),
  build("Ice Strike", "Monk", "Monk1", "Metadata/Items/Gems/SkillGemIceStrike", "Warstaff"),
  build("Eviscerate", "Duelist", "Duelist1", "Metadata/Items/Gems/SkillGemEviscerate", "One Hand Sword"),
];

export interface ReportData {
  effects: EffectsData;
  tree: TreeData;
  /** Skill record ID to the names of the ascendancies, for a skill that only an ascendancy gives. */
  exclusive: ReadonlyMap<string, readonly string[]>;
}
export function loadReportData(options: { allowUnverified: boolean }): ReportData {
  const set = loadSnapshotSet(readSnapshotSetFile(), options);
  const tools = loadToolData(options);
  const tree = loadTree(set, tools.objects).data;
  // The page data has the type Map for some rules that this function does not read.
  const known = tools as unknown as Parameters<typeof exclusiveSources>[1];
  const exclusive = new Map(tools.objects.skills.flatMap(({ id }): [string, string[]][] => { const sources = exclusiveSources(id, known); return sources === null ? [] : [[id, sources.map(({ ascendancy }) => ascendancy)]]; }));
  return { effects: loadEffects(set, tools, tree), tree, exclusive };
}

/** The skills that the character can have, in the order of their names. */
export function skillsByName({ effects, tree, exclusive }: ReportData, ascendancyId: string | null): string[] {
  const own = tree.ascendancies.find(({ id }) => id === ascendancyId)?.name;
  return Object.values(effects.skills).filter(({ id }) => exclusive.get(id)?.some((name) => name === own) ?? true).sort(compareSkills).map(({ id }) => id);
}

export interface BuildAnswers {
  match: TreeMatch;
  nodes: readonly TreeNode[];
}
export function answersFor(data: ReportData, one: ReportBuild): BuildAnswers {
  const { effects, tree } = data;
  const nodes = [...passiveTree(tree, one.className, one.ascendancyId).nodes.values()];
  return { match: matchTree(effects, nodes, { candidates: skillsByName(data, one.ascendancyId), ...one }, new Set(one.locks)), nodes };
}

const ANSWER_IDS: readonly AnswerId[] = ["works", "works sometimes", "possible", "does not work", "not known"];
const GROUPS = ["small nodes", "notables", "keystones", "ascendancy"] as const;
const groupOf = ({ kind, ascendancyId }: TreeNode): (typeof GROUPS)[number] => (ascendancyId !== undefined ? "ascendancy" : kind === "notable" ? "notables" : kind === "keystone" ? "keystones" : "small nodes");
const linesOf = ({ lines, options }: NodeAnswer): LineAnswer[] => [...lines, ...options.flatMap((option) => option.lines)];

function table({ match, nodes }: BuildAnswers): string[] {
  const rows = GROUPS.map((group) => {
    const lines = nodes.filter((node) => groupOf(node) === group).flatMap((node) => linesOf(match.node(node)));
    return `  ${group.padEnd(12)}${ANSWER_IDS.map((id) => String(lines.filter(({ answer }) => answer === id).length).padStart(17)).join("")}${String(lines.length).padStart(9)}`;
  });
  return [`  ${"lines".padEnd(12)}${ANSWER_IDS.map((id) => id.padStart(17)).join("")}${"all".padStart(9)}`, ...rows];
}

/** The report shows five ways of each need, as the page does. */
const SHOWN = 5;
const formatGroup = ({ need, ways, onlyFor }: WayGroup): string[] => [
  `      It needs ${need}${onlyFor === undefined ? "" : ` (only for ${onlyFor.join(" and ")})`}. Ways: ${ways.length}.`,
  ...ways.slice(0, SHOWN).map(({ text, also, preference }) => `        - ${text}.${also === undefined ? "" : ` It also needs ${also.join(" and ")}.`}${preference === undefined ? "" : ` It fits your preference ${preference}.`}`),
  ...(ways.length > SHOWN ? [`        and ${ways.length - SHOWN} more`] : []),
];
export function formatLine(line: LineAnswer): string[] {
  return [
    `    "${line.text.replace(/\n/g, " / ")}"`,
    `      ${(line.answer ?? "no answer").toUpperCase()}${line.subjects.length === 0 ? "" : ` (${line.subjects.join(", ")})`}: ${line.reason}${line.helps === undefined ? "" : ` It helps against ${line.helps}.`}`,
    ...line.groups.flatMap(formatGroup),
    ...(line.warning === undefined ? [] : [`      Warning: ${line.warning}`]),
  ];
}
const formatNode = (node: NodeAnswer): string[] => [`  ${node.name} [${node.id}]: ${node.answer ?? "no answer"}`, ...node.lines.flatMap(formatLine), ...node.options.flatMap((option) => [`   Option ${option.name}: ${option.answer ?? "no answer"}`, ...option.lines.flatMap(formatLine)])];

export function report(data: ReportData, builds: readonly ReportBuild[], names: readonly string[]): string {
  const out = builds.flatMap((one) => {
    const answers = answersFor(data, one);
    const { match, nodes } = answers;
    const { main, offHand } = match.set;
    const head = [`${one.title}: ${one.className}, ${one.ascendancyId ?? "no ascendancy"}, main hand ${main ?? "open"}, off-hand ${offHand ?? "open"}`, ...(match.suggestion === null ? [] : [`  Suggested by the engine: ${match.suggestion.offHand}. ${match.suggestion.reason}`])];
    if (names.length > 0) return [...head, ...names.flatMap((name) => { const found = nodes.filter((node) => node.name.toLowerCase() === name.toLowerCase()); return found.length === 0 ? [`  This tree has no node "${name}".`] : found.flatMap((node) => formatNode(match.node(node))); }), ""];
    return [...head, ...table(answers), ""];
  });
  const unknown = Object.entries(data.effects.texts).flatMap(([text, reading]) => (reading.unknown === undefined ? [] : [`  "${text.replace(/\n/g, " / ")}": ${reading.unknown}`]));
  return `${[...out, ...(names.length > 0 ? [] : ["Texts of the full tree that are not known for each build:", ...unknown])].join("\n")}\n`;
}

const DEFENCES: readonly Defence[] = ["Armour", "Evasion", "Energy Shield", "Block", "Deflect"];

export function readBuild(argv: readonly string[], data: ReportData): { builds: readonly ReportBuild[]; names: readonly string[] } {
  const { values } = parseArgs({ args: argv.filter((word) => word !== "--allow-unverified" && word !== "--"), options: { node: { type: "string", multiple: true }, skill: { type: "string" }, class: { type: "string" }, ascendancy: { type: "string" }, weapon: { type: "string" }, "off-hand": { type: "string" }, other: { type: "string", multiple: true }, "main-defence": { type: "string" }, "second-defence": { type: "string" }, prefer: { type: "string", multiple: true }, lock: { type: "string", multiple: true } } });
  const names = values.node ?? [];
  if (values.skill === undefined) return { builds: REPORT_BUILDS, names };
  const skillId = (name: string): string => {
    const found = Object.values(data.effects.skills).filter((skill) => skill.id === name || skill.name.toLowerCase() === name.toLowerCase());
    if (found.length !== 1) throw new Error(found.length === 0 ? `No skill has the name "${name}".` : `More than one skill has the name "${name}". Use the ID: ${found.map(({ id }) => id).join(", ")}.`);
    return found[0]!.id;
  };
  const defence = (name: string | undefined): Defence | null => {
    if (name === undefined) return null;
    const found = DEFENCES.find((one) => one.toLowerCase() === name.toLowerCase());
    if (found === undefined) throw new Error(`"${name}" is not a defence. Use one of these: ${DEFENCES.join(", ")}.`);
    return found;
  };
  const one: ReportBuild = { title: values.skill, className: values.class ?? "Sorceress", ascendancyId: values.ascendancy ?? null, mainSkill: skillId(values.skill), otherSkills: (values.other ?? []).map(skillId), set: { main: values.weapon ?? null, offHand: values["off-hand"] ?? null }, mainDefence: defence(values["main-defence"]), secondDefence: defence(values["second-defence"]), preferences: values.prefer ?? [], locks: (values.lock ?? []).map(Number) };
  return { builds: [one], names };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const argv = process.argv.slice(2);
    const data = loadReportData({ allowUnverified: argv.includes("--allow-unverified") });
    const { builds, names } = readBuild(argv, data);
    process.stdout.write(report(data, builds, names));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
