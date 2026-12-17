// Command line: rank the skills for a Build Intent file.
//   tsx src/rank/rank-cli.ts --file <intent.json> [--allow-unverified] [--top N] [--json]
// A relative file path counts from the folder where the user started pnpm (INIT_CWD), else from the current folder.

import { loadAscendancyLinks, loadItemSources, loadInherentOffHandGrants, loadItemGrants, loadWeaponLists, loadWeaponRequirements } from "./load-ranking-data.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { mapIntent } from "../intent/map.js";
import { readJsonFile } from "../intent/read-json.js";
import { formatIntentErrors } from "../intent/report.js";
import { parseBuildIntent } from "../intent/schema.js";
import { buildObjects } from "../objects/build.js";
import { loadModifiers } from "../objects/modifiers.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { negatedMentions } from "./mentions.js";
import { grantOnlySkills } from "./needs.js";
import { DEFAULT_TOP, formatRanking, rankSkills, serializeRanking } from "./rank.js";
import { loadTagDecisions } from "./tag-decisions.js";
import { loadPoe2dbRequirements } from "./weapons.js";

export function main(rawArgv: string[]): number {
  // pnpm can pass a bare "--" to the script. Skip it.
  const argv = rawArgv.filter((a) => a !== "--");
  const flags = ["--allow-unverified", "--json"];
  const bad = argv.find((a, i) => !flags.includes(a) && a !== "--file" && a !== "--top" && argv[i - 1] !== "--file" && argv[i - 1] !== "--top");
  if (bad !== undefined) {
    console.error(`Unknown option: ${bad}. The options are --file, --top, --allow-unverified and --json.`);
    return 1;
  }
  const fileAt = argv.indexOf("--file");
  if (fileAt < 0 || argv[fileAt + 1] === undefined || argv[fileAt + 1]!.startsWith("--")) {
    console.error("--file needs the path of a Build Intent JSON file.");
    return 1;
  }
  const topAt = argv.indexOf("--top");
  const top = topAt < 0 ? DEFAULT_TOP : Number(argv[topAt + 1]);
  if (!Number.isInteger(top) || top < 1) {
    console.error("--top needs a whole number of 1 or more.");
    return 1;
  }
  const path = resolve(process.env["INIT_CWD"] ?? process.cwd(), argv[fileAt + 1]!);
  let raw: unknown;
  try {
    raw = readJsonFile(path);
  } catch (e) {
    console.error(`Cannot read the Build Intent file ${path}: ${(e as Error).message}`);
    return 1;
  }
  const parsed = parseBuildIntent(raw);
  if (!parsed.ok) {
    process.stderr.write(formatIntentErrors(parsed.errors));
    return 1;
  }
  const allowUnverified = argv.includes("--allow-unverified");
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified });
  const objects = buildObjects(set);
  const mapped = mapIntent(parsed.intent, objects, undefined, loadModifiers({ allowUnverified }));
  const negated = negatedMentions(set, objects);
  const tagDecisions = loadTagDecisions(set, objects);
  const weaponTypeIds = new Set(objects.weaponTypes.map((w) => w.id));
  const itemGrants = loadItemGrants(set, weaponTypeIds);
  const ascendancyLinks = loadAscendancyLinks(set, objects);
  const itemSources = loadItemSources(set, weaponTypeIds);
  const data = {
    negated,
    tagDecisions,
    weaponRequirements: loadWeaponRequirements(set),
    weaponLists: loadWeaponLists(set),
    itemGrants,
    poe2dbRequirements: loadPoe2dbRequirements(objects),
    grantOnly: grantOnlySkills(objects, itemGrants, itemSources, ascendancyLinks),
    ...(mapped.hard.equipmentPair === null ? {} : { inherentOffHandGrants: loadInherentOffHandGrants(set) }),
  };
  const blueprint = makeBlueprint(parsed.intent, mapped, objects, data);
  const ranking = rankSkills(blueprint, objects, { ...data, top, ascendancyLinks, itemSources });
  process.stdout.write(argv.includes("--json") ? serializeRanking(ranking) : formatRanking(ranking));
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
