// Command line: check the support gems of a set of skills, and show the ailments before and after the supports.
//   tsx src/mechanics/supports-cli.ts --skill <name or id> [--with "<support>,<support>"] [--sockets <0 to 5>] [--weapon "<weapon>,<weapon>"]
//     [--level <n>] [--str <n>] [--dex <n>] [--int <n>]
// Repeat --skill for more skills. --with, --weapon and --sockets are for the last --skill before them. --with and --weapon can repeat. A skill can have one --sockets.
// --weapon is a weapon type, for example "Two Hand Sword" or "Dagger". Only the supports for "Bladed weapons" use it.
// All other options occur one time and are for all skills.

import { pathToFileURL } from "node:url";
import { buildObjects } from "../objects/build.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { AILMENTS, ailmentFacts, skillInput, type AilmentFact, type SkillInput } from "./ailments.js";
import { loadSupports, typedSkill } from "./load-supports.js";
import { readSkillEntries } from "./load.js";
import { checkSetups, factsWithSupports, type Character, type SkillSetup } from "./supports.js";

export const LAST_LINE = "Only these rules were checked. This is not a check of a complete build.";
const USAGE = 'Usage: pnpm supports --skill "Ice Nova" --with "Hourglass,Second Wind II" [--sockets 2] [--weapon "Two Hand Sword"] [--level 20] [--str 50] [--dex 50] [--int 50]\nRepeat --skill for more skills. --with, --weapon and --sockets belong to the --skill before them. Each skill can have one --sockets. --level, --str, --dex and --int can occur one time.';

interface Request {
  skill: string;
  supports: string[];
  weapons: string[];
  sockets?: number;
}
const CHARACTER: Readonly<Record<string, keyof Character>> = { "--level": "level", "--str": "Strength", "--dex": "Dexterity", "--int": "Intelligence" };

export function readArguments(argv: readonly string[]): { requests: Request[]; character: Character } {
  // pnpm can pass a bare "--".
  const words = argv.filter((word) => word !== "--");
  const requests: Request[] = [];
  const character: Character = {};
  for (let at = 0; at < words.length; at += 2) {
    const [option, value] = [words[at]!, words[at + 1]];
    if (option !== "--skill" && option !== "--with" && option !== "--weapon" && option !== "--sockets" && CHARACTER[option] === undefined) throw new Error(`Unknown option "${option}". ${USAGE}`);
    if (value === undefined || value.startsWith("--")) throw new Error(`${option} needs a value. ${USAGE}`);
    if (option === "--skill") requests.push({ skill: value, supports: [], weapons: [] });
    else {
      const last = requests.at(-1);
      const attribute = CHARACTER[option];
      if (attribute === undefined && last === undefined) throw new Error(`${option} must come after --skill. ${USAGE}`);
      if (option === "--with" || option === "--weapon") {
        last![option === "--with" ? "supports" : "weapons"].push(...value.split(",").map((name) => name.trim()).filter((name) => name !== ""));
        continue;
      }
      if (attribute === undefined ? last!.sockets !== undefined : character[attribute] !== undefined) {
        throw new Error(`${option} can occur only one time${attribute === undefined ? " for each --skill" : ""}. ${USAGE}`);
      }
      if (!/^\d+$/.test(value)) throw new Error(`${option} needs a whole number, not "${value}".`);
      if (attribute === undefined) last!.sockets = Number(value);
      else character[attribute] = Number(value);
    }
  }
  if (requests.length === 0) throw new Error(USAGE);
  return { requests, character };
}

/** Finds a record by its ID, by the last part of its ID or by its name. A name with more than one record is an error. */
export function findRecord<T>(records: readonly T[], kind: string, wanted: string, idOf: (record: T) => string, nameOf: (record: T) => string): T {
  const byId = records.filter((record) => idOf(record) === wanted || idOf(record).endsWith(`/${wanted}`));
  const found = byId.length > 0 ? byId : records.filter((record) => nameOf(record).toLowerCase() === wanted.toLowerCase());
  if (found.length === 0) throw new Error(`No ${kind} has the name or the ID "${wanted}".`);
  if (found.length > 1) throw new Error(`More than one ${kind} has the name "${wanted}". Use an ID:\n${found.map((record) => `  ${idOf(record)}`).sort().join("\n")}`);
  return found[0]!;
}

const factText = ({ state, conditions, note }: AilmentFact): string => [state, ...(conditions.length > 0 ? [`(${conditions.join(" ")})`] : []), ...(note === null ? [] : [`[${note}]`])].join(" ");

export function loadToolRecords() {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const { skills, weaponTypes } = buildObjects(set);
  return { skills, weaponTypes, entries: readSkillEntries(set), records: loadSupports(set) };
}

/** The text of the tool for these arguments. */
export function report(argv: readonly string[], load: () => ReturnType<typeof loadToolRecords> = loadToolRecords): string {
  const { requests, character } = readArguments(argv);
  const { skills, weaponTypes, entries, records } = load();
  const setups = requests.map(({ skill: wanted, supports, weapons, sockets }): SkillSetup & { input: SkillInput } => {
    const skill = findRecord(skills, "skill", wanted, ({ id }) => id, ({ displayName }) => displayName);
    return {
      skill: typedSkill(skill, entries),
      input: skillInput(skill, entries),
      supports: supports.map((name) => findRecord(records, "support", name, ({ id }) => id, (record) => record.name)),
      weapons: weapons.map((name) => findRecord(weaponTypes, "weapon", name, ({ id }) => id, (type) => type.name ?? type.id).id),
      ...(sockets === undefined ? {} : { sockets }),
    };
  });
  const names = new Map(setups.map(({ skill }) => [skill.id, skill.name]));
  const lines = checkSetups(setups, character).checks.map(({ state, rule, skillId, reason, label, source }) =>
    `${state.padEnd(9)} ${rule}${skillId === null ? "" : ` (${names.get(skillId)})`}: ${reason} {${label}: ${source}}`);
  for (const { skill, input, supports, weapons } of setups) {
    const before = ailmentFacts(input).ailments;
    const { facts, canSupport } = factsWithSupports(input, skill, supports, undefined, undefined, weapons);
    lines.push("", `Ailments of ${skill.name}, before and after the supports:`);
    if (facts === null) lines.push(`  The result after the supports is not given, because "Can support" is "${canSupport.state}".`);
    for (const ailment of AILMENTS) lines.push(`  ${ailment.padEnd(8)} ${factText(before[ailment])}${facts === null ? "" : `  ->  ${factText(facts.ailments[ailment])}`}`);
  }
  return `${[...lines, "", LAST_LINE].join("\n")}\n`;
}

export function main(argv: string[]): number {
  process.stdout.write(report(argv));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
