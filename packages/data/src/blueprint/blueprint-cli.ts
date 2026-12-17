// Command line: show the build input blueprint of a Build Intent file.
//   tsx src/blueprint/blueprint-cli.ts --file <intent.json> [--allow-unverified] [--json]
// A relative file path counts from the folder where the user started pnpm (INIT_CWD), else from the current folder.

import { loadAscendancyLinks, loadItemSources, loadInherentOffHandGrants, loadItemGrants, loadWeaponLists, loadWeaponRequirements } from "../rank/load-ranking-data.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mapIntent } from "../intent/map.js";
import { readJsonFile } from "../intent/read-json.js";
import { formatIntentErrors } from "../intent/report.js";
import { parseBuildIntent } from "../intent/schema.js";
import { buildObjects } from "../objects/build.js";
import { loadModifiers } from "../objects/modifiers.js";
import { negatedMentions } from "../rank/mentions.js";
import { grantOnlySkills } from "../rank/needs.js";
import { loadTagDecisions } from "../rank/tag-decisions.js";
import { loadPoe2dbRequirements } from "../rank/weapons.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { formatBlueprint, makeBlueprint, serializeBlueprint } from "./blueprint.js";

export function main(rawArgv: string[]): number {
  // pnpm can pass a bare "--" to the script. Skip it.
  const argv = rawArgv.filter((a) => a !== "--");
  const bad = argv.find((a, i) => a !== "--allow-unverified" && a !== "--json" && a !== "--file" && argv[i - 1] !== "--file");
  if (bad !== undefined) {
    console.error(`Unknown option: ${bad}. The options are --file, --allow-unverified and --json.`);
    return 1;
  }
  const fileAt = argv.indexOf("--file");
  if (fileAt < 0 || argv[fileAt + 1] === undefined || argv[fileAt + 1]!.startsWith("--")) {
    console.error("--file needs the path of a Build Intent JSON file.");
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
  const weaponTypeIds = new Set(objects.weaponTypes.map((w) => w.id));
  const itemGrants = loadItemGrants(set, weaponTypeIds);
  const grantOnly = grantOnlySkills(objects, itemGrants, loadItemSources(set, weaponTypeIds), loadAscendancyLinks(set, objects));
  const blueprint = makeBlueprint(parsed.intent, mapped, objects, {
    negated: negatedMentions(set, objects),
    tagDecisions: loadTagDecisions(set, objects),
    weaponRequirements: loadWeaponRequirements(set),
    weaponLists: loadWeaponLists(set),
    itemGrants,
    grantOnly,
    ...(mapped.hard.equipmentPair === null ? {} : { inherentOffHandGrants: loadInherentOffHandGrants(set) }),
    poe2dbRequirements: loadPoe2dbRequirements(objects),
  });
  process.stdout.write(argv.includes("--json") ? serializeBlueprint(blueprint) : formatBlueprint(blueprint));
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
