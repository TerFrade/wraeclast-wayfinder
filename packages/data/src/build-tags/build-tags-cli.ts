// Command line: print the build tags of a skill or a support with their sources, or the records that have one name.
//   tsx src/build-tags/build-tags-cli.ts [--allow-unverified] --skill "<name>" | --support "<name>" | --tag "<name>"

import { pathToFileURL } from "node:url";
import { isDeveloper } from "../blueprint/rules.js";
import { readSkillEntries } from "../mechanics/load.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { negatedMentions } from "../rank/mentions.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { BUILD_TAG_GROUPS } from "./groups.js";
import { recordNames, supportData, supportsAsSkills, type RecordName } from "./record-tags.js";

const VALUE_OPTIONS = ["--skill", "--support", "--tag"] as const;
const SUPPORT_NOTE = "The tool does not know if the support gives a thing or needs it.";

type Names = { id: string; displayName: string; names: RecordName[] };

export interface BuildTagData {
  skills: () => Names[];
  supports: () => Names[];
}

export function loadBuildTagData(options: { allowUnverified: boolean }): BuildTagData {
  const { objects, modifiers, rules } = loadToolData(options);
  const set = loadSnapshotSet(readSnapshotSetFile(), options);
  return {
    skills: () => objects.skills.filter((skill) => !isDeveloper(skill)).map((skill) => ({ id: skill.id, displayName: skill.displayName, names: recordNames(skill, objects, modifiers, rules) })),
    supports: () => {
      const data = supportData(readSkillEntries(set), objects, modifiers, negatedMentions(set, { ...objects, skills: supportsAsSkills(objects) }));
      return objects.supports.map((support) => ({ id: support.id, displayName: support.displayName, names: recordNames(support, objects, modifiers, data) }));
    },
  };
}

const key = (name: string): string => name.trim().toLowerCase();
const sourceText = ({ answer, source, from }: RecordName): string => `${answer === "yes" ? "" : `${answer}, `}${source}: ${from}`;

/** The names of one record in the order of the groups. */
export function formatRecord({ id, displayName, names }: Names, kind: "Skill" | "Support"): string {
  const out = [`${kind}: ${displayName} [${id}]`];
  for (const group of [...BUILD_TAG_GROUPS.map(({ name }) => name), null]) {
    const list = names.filter((item) => item.group === group);
    if (list.length === 0) continue;
    out.push(`  ${group ?? "No group (the search does not offer these names)"}`);
    for (const item of list) out.push(`    ${item.name}: ${sourceText(item)}`);
  }
  if (names.length === 0) out.push("  The data shows no name for it.");
  if (kind === "Support") out.push(`  ${SUPPORT_NOTE}`);
  return `${out.join("\n")}\n`;
}

/** The records that have the name. null when no record has it. */
export function formatTag(name: string, { skills, supports }: BuildTagData): string | null {
  const wanted = key(name);
  const found = ([["Skills", skills()], ["Supports", supports()]] as const).map(([title, records]) => ({
    title,
    lines: records.flatMap(({ id, displayName, names }) => names.filter((item) => key(item.name) === wanted).map((item) => ({ item, text: `    ${displayName} [${id}]: ${sourceText(item)}` }))),
  }));
  const first = found.flatMap(({ lines }) => lines)[0]?.item;
  if (first === undefined) return null;
  const out = [`${first.name}. Group: ${first.group ?? "none (the search does not offer this name)"}.`];
  for (const { title, lines } of found) out.push(`  ${title}: ${lines.length}`, ...lines.map(({ text }) => text));
  return `${out.join("\n")}\n`;
}

export function main(rawArgv: string[]): number {
  // pnpm can pass a bare "--" to the script. Skip it.
  const argv = rawArgv.filter((a) => a !== "--");
  const options: { name: (typeof VALUE_OPTIONS)[number]; value: string }[] = [];
  for (let i = 0; i < argv.length; i++) {
    const name = VALUE_OPTIONS.find((option) => option === argv[i]);
    if (name === undefined) {
      if (argv[i] === "--allow-unverified") continue;
      console.error(`Unknown option: ${argv[i]}. The options are --allow-unverified, --skill, --support and --tag.`);
      return 1;
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith("--") || value.trim() === "") {
      console.error(`${name} needs a name.`);
      return 1;
    }
    options.push({ name, value });
  }
  if (options.length !== 1) {
    console.error("Give one of --skill, --support and --tag.");
    return 1;
  }
  const { name, value } = options[0]!;
  const data = loadBuildTagData({ allowUnverified: argv.includes("--allow-unverified") });
  if (name === "--tag") {
    const text = formatTag(value, data);
    if (text === null) {
      console.error(`No skill and no support has the name "${value}".`);
      return 1;
    }
    process.stdout.write(text);
    return 0;
  }
  const kind = name === "--skill" ? "Skill" : "Support";
  const found = (kind === "Skill" ? data.skills() : data.supports()).filter(({ displayName }) => key(displayName) === key(value));
  if (found.length === 0) {
    console.error(`The data has no ${kind.toLowerCase()} with the name "${value}".`);
    return 1;
  }
  process.stdout.write(found.map((record) => formatRecord(record, kind)).join("\n"));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
