// Reads the campaign facts of the pinned data and compares them with the reviewed list. A difference stops the build of the page data.
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { passiveTree, statValueHandlers, worldAreas } from "../schemas/repoe-poe2.js";
import { actAreaLevels, uncutGemLevels, type ActLevels, type WorldArea } from "./levels.js";
import { CAMPAIGN_LIST, STAT_EFFECTS, type AscendancyPointSource, type CampaignList, type ChoiceReward, type Effect, type Effects, type FixedReward, type Place, type PointSource } from "./rewards.js";

export interface CampaignSources extends ActLevels {
  /** The patch label of the snapshot set. */
  patch: string;
  /** The passive nodes of data/passive_skill_trees/Default.json, by hash. */
  nodes: Readonly<Record<string, { id: string; name: string; stats: Readonly<Record<string, number>> }>>;
  /** Passive hash to name (data/stat_value_handlers.json). */
  optionNames: Readonly<Record<string, string>>;
  areas: Readonly<Record<string, WorldArea>>;
}

export function loadCampaignSources(set: LoadedSnapshotSet): CampaignSources {
  const read = (path: string): unknown => readSnapshotJson(set, "repoe-poe2", path);
  const areas = worldAreas.parse(read("data/world_areas.json"));
  return {
    patch: set.patch,
    nodes: passiveTree.parse(read("data/passive_skill_trees/Default.json")).passives,
    optionNames: statValueHandlers.parse(read("data/stat_value_handlers.json")).passive_hash.values,
    areas,
    areaLevels: actAreaLevels(areas),
    gemLevels: uncutGemLevels(read("data/base_items.json") as Record<string, { drop_level?: unknown }>),
  };
}

/** A reward of the reviewed list. The effects of a fixed reward come from its stats. */
export type Reward = (FixedReward & { effects: Effects }) | ChoiceReward;

export interface CampaignAct {
  act: number;
  /** The area level at the end of the act. */
  areaLevel: number;
  /** The penalty to Fire, Cold and Lightning Resistance, in %. */
  resistancePenalty: number;
  rewards: readonly Reward[];
  pointSources: readonly PointSource[];
  ascendancyPointSources: readonly AscendancyPointSource[];
}

export interface Campaign {
  acts: readonly CampaignAct[];
  gemLevels: ActLevels["gemLevels"];
}

const REWARD_NODE = "QuestFlagRewardPassive";

const fail = (what: string): never => {
  throw new Error(`Campaign rewards: ${what}`);
};
const quoted = (value: string | undefined): string => (value === undefined ? "nothing" : `"${value}"`);
/** The entries in one order, so that two equal records give the same text. */
const statsText = (stats: Readonly<Record<string, number>>): string => JSON.stringify(Object.entries(stats).sort(([one], [other]) => (one < other ? -1 : 1)));
const numbersText = (values: readonly number[]): string => [...values].sort((one, other) => one - other).join(", ");

function effectsOf({ name, stats }: FixedReward): Effects {
  const effects: Partial<Record<Effect, number>> = {};
  for (const [stat, value] of Object.entries(stats)) {
    const keys = Object.hasOwn(STAT_EFFECTS, stat) ? STAT_EFFECTS[stat]! : fail(`the stat "${stat}" of ${name} is not in the effect map.`);
    for (const key of keys) effects[key] = (effects[key] ?? 0) + value;
  }
  return effects;
}

export function buildCampaign(sources: CampaignSources, list: CampaignList = CAMPAIGN_LIST): Campaign {
  const { nodes, optionNames, areas, areaLevels } = sources;
  if (sources.patch !== list.patch) fail(`the snapshot set has patch ${sources.patch}, but the reviewed list is for patch ${list.patch}. Review the list again.`);

  const checkPlace = ({ areaId, areaName }: Place, act: number | null, name: string): void => {
    const area = areas[areaId] ?? fail(`the area ${areaId} of ${name} is not in the data.`);
    if (area.name !== areaName) fail(`the area ${areaId} of ${name} has the name "${area.name}" in the data and "${areaName}" in the list.`);
    if (area.act !== act) fail(`the area ${areaId} of ${name} is in Act ${area.act} in the data and in Act ${act} in the list.`);
  };

  const hashes = list.rewards.map(({ hash }) => String(hash));
  for (const [hash, { id, name }] of Object.entries(nodes)) if (id.startsWith(REWARD_NODE) && !hashes.includes(hash)) fail(`the node ${name} (${hash}) is new. It is not in the reviewed list.`);

  const optionHashes = list.rewards.flatMap((entry) => (entry.kind === "choice" ? entry.options.map(({ hash }) => hash) : []));
  const rewards = list.rewards.map((entry, index): Reward => {
    const { hash, name, act } = entry;
    const node = nodes[hash];
    if (node === undefined || !node.id.startsWith(REWARD_NODE)) return fail(`the node ${name} (${hash}) is missing in the data.`);
    if (hashes.indexOf(String(hash)) !== index) fail(`the node ${name} (${hash}) is in the list more than one time.`);
    if (node.name !== name) fail(`the node ${hash} has the name "${node.name}" in the data and "${name}" in the list.`);
    const stats = entry.kind === "fixed" ? entry.stats : {};
    if (statsText(node.stats) !== statsText(stats)) fail(`the node ${name} (${hash}) has the stats ${statsText(node.stats)} in the data and ${statsText(stats)} in the list.`);
    if (act !== null && entry.places.length === 0) fail(`the reward ${name} of Act ${act} has no place.`);
    for (const place of entry.places) checkPlace(place, act, name);
    if (entry.kind === "choice") {
      for (const option of entry.options) {
        if (optionHashes.filter((other) => other === option.hash).length > 1) fail(`the option ${option.hash} of ${name} is in the list more than one time.`);
        const found = optionNames[option.hash];
        if (found !== option.name) fail(`the option ${option.hash} of ${name} has the name ${quoted(found)} in the data and "${option.name}" in the list.`);
      }
      return entry;
    }
    const inText = numbersText(entry.lines.flatMap((line) => (line.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)));
    const inStats = numbersText(Object.values(stats));
    if (inText !== inStats) fail(`the text of ${name} has the numbers ${inText}, but its stats have ${inStats}.`);
    return { ...entry, effects: effectsOf(entry) };
  });
  for (const { place, act, name } of list.pointSources) {
    if (list.pointSources.filter((other) => other.name === name).length > 1) fail(`the point source ${name} is in the list more than one time.`);
    if (place !== null) checkPlace(place, act, name);
  }

  for (const { act, name } of [...list.rewards, ...list.pointSources, ...list.ascendancyPointSources]) if (act !== null && !areaLevels.has(act)) fail(`Act ${act} of ${name} is not in the data.`);
  return {
    acts: Array.from(areaLevels, ([act, areaLevel]) => ({
      act,
      areaLevel,
      resistancePenalty: list.resistancePenalty.get(act) ?? fail(`the list has no resistance penalty for Act ${act}.`),
      rewards: rewards.filter((reward) => reward.act === act),
      pointSources: list.pointSources.filter((source) => source.act === act),
      ascendancyPointSources: list.ascendancyPointSources.filter((source) => source.act === act),
    })),
    gemLevels: sources.gemLevels,
  };
}
