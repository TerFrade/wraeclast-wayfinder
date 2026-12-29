// The runs of the Path of Building (PoB) trial (decisions 10 to 12 of docs/phases/04.6-brief.md).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { LoadedSnapshotSet } from "../set.js";
import { createAdapter, rememberAnswers, type FileImport, type XmlImport } from "./adapter.js";
import { compareValues, type ComparedValue } from "./compare.js";
import type { Engine } from "./engine.js";
import type { ExpectedValues } from "./expected.js";
import { ENEMY_TYPES, INPUT_VERSION, type SetupInput, type SetupResult } from "./format.js";
import { trialRuns } from "./setups.js";

export const BUILD_FILE = fileURLToPath(new URL("../../../../docs/research/reference-builds/shade-dash-assassin-1.0.build", import.meta.url));

/** The export of the same character from PoB. Git does not have it. It has private IDs, so a result must not show its header lines. */
export const XML_FILE = fileURLToPath(new URL("../../../../docs/research/reference-builds/shade-dash-assassin-pob.xml", import.meta.url));

export const readXmlFile = (): string => readFileSync(XML_FILE, "utf8");

/** The file names the slots of the coins "Coin 1" and "Coin 2". The slots of PoB have a longer name. */
export const COIN_SLOTS = [1, 2].map((number) => ({ from: `Coin ${number}`, to: `Prospero's Coin ${number}` }));

export const readBuildFile = (): string => readFileSync(BUILD_FILE, "utf8");

/** The separate calculation, saved before a person read a PoB value. A run with no entry has a support that the calculation does not know. */
export const readExpectedValues = (): Record<string, ExpectedValues> => JSON.parse(readFileSync(new URL("./expected-values.json", import.meta.url), "utf8")) as Record<string, ExpectedValues>;

const gem = (id: string): string => `Metadata/Items/${id}`;
/**
 * The build of the owner (question C54). The file gives the passives and the skills. It has no character level and no enemy, so these values are our choice.
 * PoB reads no items from the file, so the setup has no weapon.
 */
export const BUILD_FILE_INPUT: SetupInput = {
  version: INPUT_VERSION,
  characterClass: "Shadow",
  characterLevel: 90,
  skill: {
    id: gem("Gem/SkillGemShadowAssault"),
    gemLevel: 19,
    supports: ["Gems/SupportGemConcentratedEffect", "Gems/SupportGemCrescendoThree", "Gems/SupportGemMartialTempoTwo", "Gem/SupportGemHeft", "Gems/SupportGemCloseCombatTwo"].map(gem),
  },
  weapon: null,
  modifierLines: [],
  resistancePenalty: -60,
  enemy: { type: "None", level: 90 },
};

/** The export has the level, the weapon and the supports. It has no enemy, so the enemy is our choice. 82 is the level that PoB uses for its bosses in the endgame. */
export const XML_INPUT: SetupInput = { ...BUILD_FILE_INPUT, characterLevel: 87, weapon: gem("Weapons/OneHandWeapons/Daggers/FourDagger6Endgame"), enemy: { type: "None", level: 82 } };

/** The rewards that docs/research/reference-builds/shade-dash-assassin.md confirms: +10% from the campaign and +5% from the three Tattoos. */
export const CONFIRMED_REWARDS: string[] = ["Fire", "Cold", "Lightning"].flatMap((type) => [`+10% to ${type} Resistance`, `+5% to ${type} Resistance`]);

export interface XmlRun {
  name: "as it is" | "with the coins" | "without the quest rewards of the tree" | "with only the confirmed rewards";
  result: SetupResult;
  imported: XmlImport | null;
}

export interface TrialResult {
  runs: { id: string; enemy: string; result: SetupResult }[];
  compared: { id: string; values: ComparedValue[] }[];
  buildFile: { result: SetupResult; imported: FileImport | null };
  xml: XmlRun[];
}

export async function runTrial(set: LoadedSnapshotSet, engine: Engine): Promise<TrialResult> {
  const adapter = createAdapter(set, rememberAnswers(engine));
  const expected = readExpectedValues();
  const runs: TrialResult["runs"] = [];
  const compared: TrialResult["compared"] = [];
  for (const { id, input } of trialRuns(set)) {
    for (const enemy of ENEMY_TYPES) {
      const result = await adapter.calculate({ ...input, enemy: { ...input.enemy, type: enemy } });
      runs.push({ id, enemy, result });
      const own = expected[id];
      if (enemy === "None" && own !== undefined && result.values !== null) compared.push({ id, values: compareValues(own, result.values) });
    }
  }
  const buildFile = await adapter.calculateBuildFile(BUILD_FILE_INPUT, readBuildFile());
  const file = readXmlFile();
  const xml: XmlRun[] = [
    { name: "as it is", ...(await adapter.calculateXml(XML_INPUT, file)) },
    { name: "with the coins", ...(await adapter.calculateXml(XML_INPUT, file, { renameSlots: COIN_SLOTS })) },
    { name: "without the quest rewards of the tree", ...(await adapter.calculateXml(XML_INPUT, file, { withoutQuestRewards: true })) },
    { name: "with only the confirmed rewards", ...(await adapter.calculateXml({ ...XML_INPUT, modifierLines: CONFIRMED_REWARDS }, file, { withoutQuestRewards: true })) },
  ];
  return { runs, compared, buildFile, xml };
}
