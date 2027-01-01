// The check of the passive tree against Path of Building (PoB), only on or off (phase 4.2B, task 6). It gives no number to the product (D-130).
//   tsx src/pob/tree-check.ts FILE    add each notable that PoB reads completely, and that has no condition, to a setup of three skills, and write the result to FILE
// PoB: do the damage values of the setup change when the player has the node? Ours: does a damage effect of the node work for the main skill?

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadSnapshotSet, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import type { TopicId } from "../tree/effects.js";
import type { EffectsData } from "../tree/load-effects.js";
import { matchTree } from "../tree/match.js";
import { passiveTree, type TreeNode } from "../tree/tree.js";
import { loadReportData, REPORT_BUILDS, type ReportBuild, type ReportData } from "../tree/tree-effects-cli.js";
import { createAdapter, type Adapter } from "./adapter.js";
import { startEngine } from "./engine.js";
import { INPUT_VERSION, type SetupInput, type SetupValues } from "./format.js";
import { readBaseItems, trialWeapon } from "./setups.js";

/** The topics that PoB counts in the damage values of a setup. */
export const DAMAGE_TOPICS: readonly TopicId[] = ["damage", "damage-over-time", "extra-damage", "conversion", "added-damage", "penetration", "crit", "accuracy", "attack-speed", "cast-speed", "skill-speed", "skill-level", "ignite", "poison", "bleeding", "ailment"];
const DAMAGE_VALUES = ["hit", "averageHit", "critChance", "hitChance", "speed", "usesPerSecond", "hitDps", "damageOverTimeDps", "igniteDps", "allDps"] as const satisfies readonly (keyof SetupValues)[];

/** One request may not be longer than the time limit of the engine. */
const NODES_FOR_EACH_REQUEST = 40;

const linesOf = (node: TreeNode): string[] => [...node.stats, ...(node.options ?? []).flatMap(({ stats }) => stats)];

/** The notables of the main tree with only lines that PoB reads completely and that have no condition. */
export const checkedNodes = (nodes: readonly TreeNode[], { texts }: EffectsData): TreeNode[] =>
  nodes.filter((node) => node.kind === "notable" && node.ascendancyId === undefined && linesOf(node).every((text) => texts[text]?.source === "Path of Building" && texts[text].effects.every(({ states }) => states.length === 0)));

/** Our answer with only the damage effects of the lines. */
export function damageAnswer(data: EffectsData, nodes: readonly TreeNode[], build: ReportBuild): (node: TreeNode) => boolean {
  const texts = Object.fromEntries(Object.entries(data.texts).map(([text, reading]) => [text, { ...reading, effects: reading.effects.filter(({ topic }) => DAMAGE_TOPICS.includes(topic)) }]));
  const match = matchTree({ ...data, texts }, nodes, build);
  return (node) => linesOf(node).some((text) => texts[text]!.effects.length > 0 && match.line(text).answer === "works");
}

export const changedValues = (before: SetupValues, after: SetupValues): string[] => DAMAGE_VALUES.filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));

export interface CheckedNode {
  id: number;
  name: string;
  lines: string[];
  ours: boolean;
  pob: string[];
  unread: string[];
}

export function setupOf(set: LoadedSnapshotSet, build: ReportBuild): SetupInput {
  const { main } = build.set;
  // PoB has no wand with physical damage. A spell needs no weapon.
  const weapon = main === null || main === "Wand" ? null : trialWeapon(readBaseItems(set), main, 80);
  return { version: INPUT_VERSION, characterClass: build.className, characterLevel: 80, skill: { id: build.mainSkill!, gemLevel: 18, supports: [] }, weapon, modifierLines: [], resistancePenalty: -60, enemy: { type: "Boss", level: 80 } };
}

export async function checkBuild(adapter: Pick<Adapter, "comparePassives">, input: SetupInput, { effects, tree }: ReportData, build: ReportBuild): Promise<CheckedNode[]> {
  const nodes = [...passiveTree(tree, build.className, null).nodes.values()];
  const checked = checkedNodes(nodes, effects);
  const ours = damageAnswer(effects, nodes, build);
  const found: CheckedNode[] = [];
  for (let start = 0; start < checked.length; start += NODES_FOR_EACH_REQUEST) {
    const part = checked.slice(start, start + NODES_FOR_EACH_REQUEST);
    const { before, nodes: after } = await adapter.comparePassives(input, part.map(({ id }) => id));
    for (const [place, node] of part.entries()) {
      const { id, name, unread, values } = after[place]!;
      if (id !== node.id || name.trim() !== node.name) throw new Error(`PoB has the name "${name}" for the node ${node.id}, and not "${node.name}".`);
      found.push({ id, name, lines: linesOf(node), ours: ours(node), pob: changedValues(before, values), unread });
    }
  }
  return found;
}

async function run(file: string): Promise<void> {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const data = loadReportData({ allowUnverified: true });
  const engine = await startEngine();
  try {
    const adapter = createAdapter(set, engine);
    const result: Record<string, { input: SetupInput; nodes: CheckedNode[] }> = {};
    for (const build of REPORT_BUILDS.filter(({ title }) => title !== "Eviscerate")) {
      const input = setupOf(set, build);
      const started = performance.now();
      const nodes = await checkBuild(adapter, input, data, build);
      result[build.title] = { input, nodes };
      const different = nodes.filter(({ ours, pob }) => ours !== pob.length > 0);
      console.log(`${build.title}: ${nodes.length} notables, ${nodes.length - different.length} agree, ${different.length} different, ${Math.round((performance.now() - started) / 1000)} s.`);
      for (const { id, name, ours, pob, lines } of different) console.log(`  ${name} [${id}]: ours ${ours ? "yes" : "no"}, PoB ${pob.length > 0 ? pob.join(", ") : "no"}. ${lines.join(" / ").replaceAll("\n", " ")}`);
    }
    writeFileSync(file, `${JSON.stringify(result, null, 1)}\n`);
  } finally {
    await engine.stop();
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (file === undefined) throw new Error("Give the name of the result file.");
  await run(resolve(file));
}
