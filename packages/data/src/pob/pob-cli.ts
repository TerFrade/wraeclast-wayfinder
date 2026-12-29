// Command line of the Path of Building (PoB) calculation trial.
//   pnpm pob             calculate one sample setup
//   pnpm pob download    get the pinned PoB files into data/pob-engine/
//   pnpm pob trial FILE  calculate all setups of the trial, and write the results to FILE
//   pnpm pob speed       measure 100 calculations in one process

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadSnapshotSet, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import { createAdapter } from "./adapter.js";
import { downloadEngine } from "./engine-files.js";
import { startEngine, type Engine } from "./engine.js";
import type { SetupResult } from "./format.js";
import { trialRuns } from "./setups.js";
import { runTrial } from "./trial.js";

const SAMPLE_RUN = "spark/2/SkillGemSpark+SupportGemConsideredCasting";
const MIB = 2 ** 20;

async function withEngine(work: (set: LoadedSnapshotSet, engine: Engine) => Promise<void>): Promise<void> {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const engine = await startEngine();
  try {
    await work(set, engine);
    console.log(`\nPoB start: ${(engine.startMs / 1000).toFixed(1)} s. Highest memory: ${Math.round(engine.peakMemoryBytes() / MIB)} MiB.`);
  } finally {
    await engine.stop();
  }
}

function show(result: SetupResult): void {
  console.log(`State: ${result.state}${result.problem === null ? "" : `. ${result.problem}`}`);
  console.log("\nInput:", JSON.stringify(result.input, null, 1));
  console.log("\nValues (null: PoB gives no value):", JSON.stringify(result.values, null, 1));
  console.log("\nEffects that are missing or not known:");
  for (const { source, effect, answer, reason } of result.leftOut) console.log(`- ${answer}: ${source}, ${effect}. ${reason}`);
  if (result.leftOut.length === 0) console.log("- none");
  console.log("\nReviewed effects:");
  for (const { source, effect, answer, basis, reason } of result.accepted) console.log(`- ${answer} (${basis}): ${source}, ${effect}. ${reason}`);
  console.log("\nAssumptions:");
  for (const line of result.assumptions.general) console.log(`- ${line}`);
  const settings = (applies: boolean): string => result.assumptions.settings.filter((setting) => setting.applies === applies).map(({ name, value }) => `${name} = ${value}`).join(", ");
  console.log(`- PoB settings for this setup: ${settings(true)}`);
  console.log(`- PoB settings that PoB does not show for this setup: ${settings(false)}`);
  console.log(`- PoB settings that are off: ${result.assumptions.off.join(", ")}`);
  console.log("\nVersions:", JSON.stringify(result.versions, null, 1));
}

async function sample(): Promise<void> {
  await withEngine(async (set, engine) => {
    const run = trialRuns(set).find(({ id }) => id === SAMPLE_RUN);
    if (run === undefined) throw new Error(`The trial has no run ${SAMPLE_RUN}.`);
    show(await createAdapter(set, engine).calculate(run.input));
  });
}

async function trial(file: string): Promise<void> {
  await withEngine(async (set, engine) => {
    const result = await runTrial(set, engine);
    writeFileSync(file, `${JSON.stringify(result, null, 1)}\n`);
    for (const { id, enemy, result: { state, leftOut } } of result.runs) console.log(`${state}\t${enemy}\t${id}\t${leftOut.length}`);
    console.log(`\nBuild file: ${result.buildFile.result.state}`);
    for (const { name, result: { state, leftOut } } of result.xml) console.log(`PoB export, ${name}: ${state}\t${leftOut.length}`);
    for (const { id, values } of result.compared) for (const { name, expected, pob, limit, ok } of values) if (!ok) console.log(`Difference: ${id}, ${name}: expected ${expected}, PoB ${pob}, limit ${limit}`);
  });
}

async function speed(): Promise<void> {
  await withEngine(async (set, engine) => {
    const adapter = createAdapter(set, engine);
    // Setups with no support need one PoB calculation each.
    const inputs = trialRuns(set).flatMap(({ input }) => (input.skill.supports.length === 0 ? [input] : []));
    const times: number[] = [];
    for (let index = 0; index < 100; index += 1) {
      const started = performance.now();
      await adapter.calculate(inputs[index % inputs.length]!);
      times.push(performance.now() - started);
    }
    const sorted = [...times].sort((one, other) => one - other);
    console.log(`100 calculations: ${(times.reduce((sum, time) => sum + time, 0) / 1000).toFixed(1)} s. First: ${Math.round(times[0]!)} ms. Middle: ${Math.round(sorted[50]!)} ms. Slowest: ${Math.round(sorted[99]!)} ms.`);
  });
}

async function main(args: readonly string[]): Promise<void> {
  const [command, file] = args;
  if (args.length === 0) return sample();
  if (command === "download" && args.length === 1) return downloadEngine(console.log);
  if (command === "trial" && file !== undefined && args.length === 2) return trial(resolve(file));
  if (command === "speed" && args.length === 1) return speed();
  throw new Error("Usage: pnpm pob [download | trial FILE | speed]");
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
