// The campaign rewards with the pinned data. All these tests are in one file, because the data loads one time for each file.
import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { buildObjects } from "../objects/build.js";
import type { SkillObject } from "../objects/schemas.js";
import { treeData } from "../schemas/ggg-skilltree.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { buildCampaign, loadCampaignSources, type Campaign, type CampaignSources } from "./campaign.js";
import { actAreaLevels, gemLevelState, highestGemLevel, uncutGemLevels } from "./levels.js";
import { campaignPageSchema } from "./page-schema.js";
import { campaignPage } from "./page.js";
import { CAMPAIGN_LIST, type CampaignList, type ChoiceReward, type Effects, type FixedReward, type RewardEntry } from "./rewards.js";
import { effectTotals, endOfAct, startOfPlan, temporarySkillAnswer } from "./state.js";

let sources: CampaignSources;
let campaign: Campaign;
let skills: readonly SkillObject[];
let officialNodes: Readonly<Record<string, { name?: string; stats: readonly string[]; variantEffects?: readonly { effect: number; stats: readonly string[] }[] }>>;
beforeAll(() => {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  sources = loadCampaignSources(set);
  campaign = buildCampaign(sources);
  ({ skills } = buildObjects(set));
  officialNodes = (readSnapshotJson(set, "ggg-skilltree", "data.json") as { nodes: typeof officialNodes }).nodes;
}, 60_000);

const ACTS = [1, 2, 3, 4, 5, 6];
const choices = CAMPAIGN_LIST.rewards.filter((reward): reward is ChoiceReward => reward.kind === "choice");
const names = (rewards: readonly { name: string }[]): string[] => rewards.map(({ name }) => name);
const added = (before: Record<string, number>, effects: Effects): Record<string, number> =>
  Object.fromEntries(Object.entries(before).map(([key, value]) => [key, value + ((effects as Record<string, number>)[key] ?? 0)]));

/** The tables of the approved brief, written by hand: act, name, places, details and texts. */
const REWARD_TABLE = [
  [1, "Head of the Winter Wolf", ["Clearfell"], "Beira", ["+10% to Cold Resistance"]],
  [1, "Gembloom Skull", ["Freythorn"], "King in the Mists", ["+30 to Spirit"]],
  [1, "Candlemass' Essence", ["Ogham Manor"], "Candlemass", ["+20 to maximum Life"]],
  [2, "Clan Relics", ["Valley of the Titans"], null, []],
  [2, "Sisters of Garukhan", ["The Spires of Deshar"], "Shrine", ["+10% to Lightning Resistance"]],
  [3, "Venom Draught", ["The Venom Crypts"], null, []],
  [3, "The Flame Core", ["Jiquani's Machinarium"], "Blackjaw", ["+10% to Fire Resistance"]],
  [3, "Gemrot Skull", ["The Azak Bog"], "Ignagduk", ["+30 to Spirit"]],
  [4, "Karui Lesson", ["Whakapanu Island"], "Great White One", []],
  [4, "Eye of Hinekora", ["Eye of Hinekora"], null, ["5% increased maximum Mana"]],
  [4, "Tattoo of Tawhoa", ["Halls of the Dead"], "Tests", []],
  [4, "Tattoo of Tasalio", ["Halls of the Dead"], "Tests", []],
  [4, "Tattoo of Ngamahu", ["Halls of the Dead"], "Tests", []],
  [4, "Goddess of Justice", ["Solitary Confinement (poe2db)", "Abandoned Prison (Maxroll)"], null, []],
  [5, "Mysterious Vial", ["The Cisterns"], null, ["5% increased maximum Life"]],
  [5, "Gemcrust Skull", ["Blighted Crypt"], null, ["+40 to Spirit"]],
];
const OPTION_TABLE = [
  ["Clan Relics", 59392, ["+1 Charm Slot", "30% increased Charm Charges gained"]],
  ["Clan Relics", 53229, ["+1 Charm Slot", "30% increased Charm Effect Duration"]],
  ["Venom Draught", 51539, ["25% increased Stun Threshold"]],
  ["Venom Draught", 1322, ["30% increased Elemental Ailment Threshold"]],
  ["Venom Draught", 23584, ["25% increased Mana Regeneration Rate"]],
  ["Karui Lesson", 53541, ["30% increased Armour, Evasion and Energy Shield"]],
  ["Karui Lesson", 28333, ["+15% of Armour also applies to Elemental Damage", "Gain Deflection Rating equal to 12% of Evasion Rating", "12% faster start of Energy Shield Recharge"]],
  ["Tattoo of Tawhoa", 27836, ["+5 to Dexterity"]],
  ["Tattoo of Tawhoa", 24890, ["+5% to Lightning Resistance"]],
  ["Tattoo of Tasalio", 29191, ["+5 to Intelligence"]],
  ["Tattoo of Tasalio", 37405, ["+5% to Cold Resistance"]],
  ["Tattoo of Ngamahu", 28411, ["+5 to Strength"]],
  ["Tattoo of Ngamahu", 47471, ["+5% to Fire Resistance"]],
  ["Goddess of Justice", 37114, ["30% increased Life Recovery from Flasks"]],
  ["Goddess of Justice", 57480, ["30% increased Mana Recovery from Flasks"]],
];
const POINT_TABLE = [
  [1, "Crowbell", "Hunting Grounds"],
  [1, "Una's Lute", "Ogham Farmlands"],
  [2, "Kabala", "Keth"],
  [2, "Final Letter", "Deshar"],
  [3, "Mighty Silverfist", "Jungle Ruins"],
  [3, "Sacrificial Heart", "Aggorat"],
  [4, "Dark Mists", "Journey's End"],
  [4, "Yama", "Trial of the Ancestors"],
  [5, "Dear Veronica", "The Grand Arena"],
  [5, "Armando", "Den of Pleasure"],
  [6, "Oriana", "Oriana's Dream"],
  [6, "Doryani", null],
];

/** "[Spirit|Spirit]" and "[Resistances]" are marks. The page shows the last part. */
const plain = (line: string): string => line.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");

it("has the names and the lines of the official tree for the 12 fixed rewards", () => {
  const fixedRewards = CAMPAIGN_LIST.rewards.filter((reward): reward is FixedReward => reward.kind === "fixed");
  expect(fixedRewards).toHaveLength(12);
  for (const { hash, name, lines } of fixedRewards) expect({ name: officialNodes[hash]?.name, lines: officialNodes[hash]?.stats.map(plain) }, name).toEqual({ name, lines });
});

it("has the values of the official tree for the 15 options", () => {
  expect(choices.flatMap(({ options }) => options)).toHaveLength(15);
  // The order of the options and of the lines can be different in the tree.
  const byHash = (options: readonly { hash: number; lines: readonly string[] }[]) =>
    options.map(({ hash, lines }) => ({ hash, lines: [...lines].sort() })).sort((a, b) => a.hash - b.hash);
  for (const { hash, name, options } of choices) {
    const node = officialNodes[hash];
    expect(node?.name).toBe(name);
    expect(byHash(options), name).toEqual(byHash(node!.variantEffects!.map(({ effect, stats }) => ({ hash: effect, lines: stats.map(plain) }))));
  }
  // The values are not from a community source.
  expect(CAMPAIGN_LIST.community.map(({ facts }) => facts)).not.toContain("Values of the options");
});

it("checks the field of the option values in the schema of the official tree", () => {
  const tree = (variantEffects: unknown) => treeData.safeParse({
    tree: "", classes: [], groups: {}, skillOverrides: {}, jewelSlots: [], min_x: 0, min_y: 0, max_x: 0, max_y: 0,
    nodes: { 1: { group: 1, orbit: 0, orbitIndex: 0, out: [], in: [], ...(variantEffects === undefined ? {} : { variantEffects }) } },
  }).success;
  expect(tree(undefined)).toBe(true);
  expect(tree(officialNodes[22820]!.variantEffects)).toBe(true);
  for (const wrong of [{}, [{ effect: "59392", stats: [] }], [{ effect: 59392 }]]) expect(tree(wrong), JSON.stringify(wrong)).toBe(false);
});

it("has the rewards, the options and the point sources of the tables in the brief", () => {
  const rewards = campaign.acts.flatMap((one) => one.rewards);
  expect(rewards.map((reward) => [
    reward.act, reward.name, reward.places.map(({ areaName, source }) => (source === undefined ? areaName : `${areaName} (${source})`)), reward.places[0]!.detail ?? null, reward.kind === "fixed" ? reward.lines : [],
  ])).toEqual(REWARD_TABLE);
  expect(rewards.flatMap((reward) => (reward.kind === "choice" ? reward.options.map(({ hash, lines }) => [reward.name, hash, lines]) : []))).toEqual(OPTION_TABLE);
  expect(campaign.acts.flatMap((one) => one.pointSources).map(({ act, name, place }) => [act, name, place?.areaName ?? null])).toEqual(POINT_TABLE);
});

describe("the state at the end of each act", () => {
  it("has the expected results of the brief", () => {
    const gem = ({ level, atLeast }: { level: number | null; atLeast: boolean }): string => `${atLeast ? "at least " : ""}${level}`;
    const rows = campaign.acts.map(({ act }) => {
      const { areaLevel, passivePoints, totals, resistancePenalty, gemLevels } = endOfAct(campaign, act);
      return [act, areaLevel, passivePoints.campaign, totals.spirit, totals.fireResistance, totals.coldResistance, totals.lightningResistance, resistancePenalty, gem(gemLevels.skill), gem(gemLevels.support), gem(gemLevels.spirit)];
    });
    expect(rows).toEqual([
      [1, 15, 4, 30, 0, 10, 0, 0, "5", "1", "5"],
      [2, 31, 8, 30, 0, 10, 10, -10, "8", "2", "8"],
      [3, 45, 12, 60, 10, 10, 10, -20, "11", "4", "11"],
      [4, 53, 16, 60, 10, 10, 10, -30, "13", "4", "13"],
      [5, 60, 20, 100, 10, 10, 10, -40, "14", "5", "14"],
      [6, 64, 24, 100, 10, 10, 10, -50, "at least 14", "5", "at least 14"],
    ]);
    const other = ACTS.map((act) => {
      const { flatLife, increasedMana, increasedLife, strength, dexterity, intelligence, charmSlots } = endOfAct(campaign, act).totals;
      return [flatLife, increasedMana, increasedLife, strength, dexterity, intelligence, charmSlots];
    });
    expect(other).toEqual([[20, 0, 0], [20, 0, 0], [20, 0, 0], [20, 5, 0], [20, 5, 5], [20, 5, 5]].map((row) => [...row, 0, 0, 0, 0]));
  });

  it("is the state of the act before it plus the rewards of the act", () => {
    ACTS.slice(1).forEach((act, index) => {
      const before = endOfAct(campaign, act - 1);
      const after = endOfAct(campaign, act);
      const { rewards, pointSources } = campaign.acts[index + 1]!;
      expect(after.rewards).toEqual([...before.rewards, ...rewards]);
      expect(after.openChoices).toEqual([...before.openChoices, ...rewards.filter(({ kind }) => kind === "choice")]);
      expect(after.totals).toEqual(rewards.reduce((totals, reward) => (reward.kind === "fixed" ? added(totals, reward.effects) : totals), before.totals as Record<string, number>));
      expect(after.passivePoints.campaign).toBe(before.passivePoints.campaign + pointSources.reduce((sum, { points }) => sum + points, 0));
      expect(after.passivePoints.campaign).toBeGreaterThanOrEqual(before.passivePoints.campaign);
      expect(after.totals.spirit).toBeGreaterThanOrEqual(before.totals.spirit);
    });
  });

  it("does not make a number from an unknown level", () => {
    const pointsOf = (level?: number) => endOfAct(campaign, 3, level === undefined ? {} : { level }).passivePoints;
    expect(pointsOf()).toEqual({ campaign: 12, level: null, total: null });
    expect(pointsOf(1)).toEqual({ campaign: 12, level: 0, total: 12 });
    expect(pointsOf(100)).toEqual({ campaign: 12, level: 99, total: 111 });
    for (const level of [0, 101, 30.5, -1, NaN]) expect(() => pointsOf(level)).toThrow("is not a whole number from 1 to 100.");
    for (const act of [0, 7, 1.5]) expect(() => endOfAct(campaign, act)).toThrow(`Act ${act} is not an act of the campaign.`);
  });

  it("has the ascendancy points of the two trials, with their source", () => {
    expect(ACTS.map((act) => endOfAct(campaign, act).ascendancyPoints)).toEqual([0, 2, 4, 4, 4, 4]);
    expect(startOfPlan(campaign, { act: 3 }).state.ascendancyPoints).toBe(2);
    const { acts, facts } = campaignPage(campaign);
    expect(acts.map(({ totals }) => totals.find(({ name }) => name === "Ascendancy points")!.text)).toEqual([0, 2, 4, 4, 4, 4].map((points) => `${points} from the campaign`));
    expect(facts.community).toContainEqual({ name: "Number of ascendancy points", text: "Maxroll, read on 2026-12-29" });
    expect(() => buildCampaign(sources, { ...CAMPAIGN_LIST, ascendancyPointSources: [{ act: 7, name: "Trial", points: 2 }] })).toThrow("Act 7 of Trial is not in the data.");
  });

  it("counts all elements for the endgame stat, and has no endgame reward in an act", () => {
    const endgame = CAMPAIGN_LIST.rewards.filter(({ act }) => act === null);
    expect(names(endgame)).toEqual(["Vorana's Boon", "Uhtred's Boon", "Medved's Boon"]);
    expect(names(endOfAct(campaign, 6).rewards)).toHaveLength(16);
    for (const name of names(endgame)) expect(names(endOfAct(campaign, 6).rewards)).not.toContain(name);
    const inAct = buildCampaign(sources, { ...CAMPAIGN_LIST, rewards: CAMPAIGN_LIST.rewards.map((reward) => (reward.act === null ? { ...reward, act: 6, places: [{ areaId: "G6_5", areaName: "Oriana's Dream" }] } : reward)) });
    expect(endOfAct(inAct, 6).totals).toMatchObject({ spirit: 110, fireResistance: 15, coldResistance: 15, lightningResistance: 15, increasedLife: 10, increasedMana: 10 });
  });
});

describe("the options", () => {
  it("adds each option one time, and closes only its choice", () => {
    const base = endOfAct(campaign, 6);
    expect(names(base.openChoices)).toEqual(names(choices));
    expect(choices.flatMap(({ options }) => options)).toHaveLength(15);
    for (const choice of choices) for (const { hash, effects } of choice.options) {
      // The same option two times counts one time.
      for (const options of [[hash], [hash, hash]]) {
        const state = endOfAct(campaign, 6, { options });
        expect(state.totals).toEqual(added(base.totals, effects));
        expect(names(state.openChoices)).toEqual(names(choices.filter((other) => other !== choice)));
      }
    }
  });

  it("has the effects of the texts, and no effect for a text that the state does not add", () => {
    const effects = Object.fromEntries(choices.flatMap(({ options }) => options.filter((option) => Object.keys(option.effects).length > 0).map((option) => [option.name, [option.effects, option.lines[0]]])));
    expect(effects).toEqual({
      "Kabala Clan Relic": [{ charmSlots: 1 }, "+1 Charm Slot"],
      "Sun Clan Relic": [{ charmSlots: 1 }, "+1 Charm Slot"],
      "Dexterity Tattoo of Tawhoa": [{ dexterity: 5 }, "+5 to Dexterity"],
      "Lightning Tattoo of Tawhoa": [{ lightningResistance: 5 }, "+5% to Lightning Resistance"],
      "Intelligence Tattoo of Tasalio": [{ intelligence: 5 }, "+5 to Intelligence"],
      "Cold Tattoo of Tasalio": [{ coldResistance: 5 }, "+5% to Cold Resistance"],
      "Strength Tattoo of Ngamahu": [{ strength: 5 }, "+5 to Strength"],
      "Fire Tattoo of Ngamahu": [{ fireResistance: 5 }, "+5% to Fire Resistance"],
    });
    expect(effectTotals([{ spirit: 1 }, { spirit: 2, strength: 3 }])).toMatchObject({ spirit: 3, strength: 3, dexterity: 0 });
  });

  it("refuses an unknown option, an option of a later act and two options of one choice", () => {
    expect(() => endOfAct(campaign, 6, { options: [1] })).toThrow("No campaign reward has the option 1.");
    // The hash of a reward is not an option.
    expect(() => endOfAct(campaign, 6, { options: [22820] })).toThrow("No campaign reward has the option 22820.");
    expect(() => endOfAct(campaign, 2, { options: [51539] })).toThrow("The option Venom Draught of Stone is for a reward of Act 3. The player did not complete this act.");
    expect(() => startOfPlan(campaign, { act: 3, options: [51539] })).toThrow("The player did not complete this act.");
    expect(() => endOfAct(campaign, 2, { options: [59392, 53229] })).toThrow("The choice Clan Relics has more than one selected option.");
  });
});

describe("the three inputs", () => {
  it("starts the plan at the current act", () => {
    const { acts, state, notKnownIfTaken } = startOfPlan(campaign, { act: 3 });
    expect(acts).toEqual([3, 4, 5, 6]);
    expect(state.rewards).toEqual(endOfAct(campaign, 2).rewards);
    expect(state.passivePoints).toEqual({ campaign: 8, level: null, total: null });
    expect(names(notKnownIfTaken.rewards)).toEqual(["Venom Draught", "The Flame Core", "Gemrot Skull"]);
    expect(names(notKnownIfTaken.pointSources)).toEqual(["Mighty Silverfist", "Sacrificial Heart"]);
    expect(startOfPlan(campaign, { act: 3, level: 30 }).state.passivePoints).toEqual({ campaign: 8, level: 29, total: 37 });
  });

  it("starts at Act 1 with no reward, also when the act is not given", () => {
    const first = startOfPlan(campaign, { act: 1 });
    expect(first.acts).toEqual(ACTS);
    expect(first.state).toMatchObject({ rewards: [], openChoices: [], passivePoints: { campaign: 0, level: null, total: null } });
    expect(Object.values(first.state.totals).every((total) => total === 0)).toBe(true);
    expect(startOfPlan(campaign)).toEqual(first);
    for (const act of [0, 7, 2.5]) expect(() => startOfPlan(campaign, { act })).toThrow(`Act ${act} is not an act of the campaign.`);
  });

  it("uses the temporary skill only while the target is not available", () => {
    const idOf = (name: string): string => skills.find(({ displayName, craftingLevel }) => displayName === name && craftingLevel > 0)!.id;
    const answer = (act: number, target: string, temporary?: string) => temporarySkillAnswer(campaign, skills, { act, targetId: idOf(target), ...(temporary === undefined ? {} : { temporaryId: idOf(temporary) }) });
    expect(answer(1, "Cyclone", "Bloodied Blade")).toEqual({ state: "accepted", reason: "Cyclone is not available in Act 1." });
    expect(answer(2, "Cyclone", "Bloodied Blade")).toEqual({ state: "refused", reason: "Cyclone is available." });
    expect(answer(1, "Cyclone", "Ball Lightning")).toEqual({ state: "refused", reason: "Ball Lightning is not available in Act 1." });
    expect(answer(1, "Cyclone", "Cyclone")).toEqual({ state: "refused", reason: "Cyclone is the target main skill." });
    expect(answer(1, "Cyclone")).toMatchObject({ state: "not given" });
    expect(() => temporarySkillAnswer(campaign, skills, { act: 1, targetId: idOf("Cyclone"), temporaryId: "none" })).toThrow('No skill has the ID "none".');
    // The data does not show if gem level 15 is available in Act 6, and it has no gem level 0.
    const skill = (id: string, craftingLevel: number) => ({ id, displayName: id, craftingLevel });
    const own = [skill("Low", 1), skill("High", 15), skill("None", 0)];
    expect(temporarySkillAnswer(campaign, own, { act: 6, targetId: "High", temporaryId: "Low" })).toEqual({ state: "not known", reason: "The data does not show if High is available in Act 6." });
    expect(temporarySkillAnswer(campaign, own, { act: 5, targetId: "High", temporaryId: "Low" }).state).toBe("accepted");
    expect(temporarySkillAnswer(campaign, own, { act: 5, targetId: "High", temporaryId: "None" })).toEqual({ state: "not known", reason: "The data does not show if None is available in Act 5." });
  });
});

describe("the levels", () => {
  it("does not separate gem levels with the same item level", () => {
    const highest = (levels: [number, number][], areaLevel: number) => highestGemLevel(new Map(levels), areaLevel);
    // No tie.
    expect(highest([[1, 1], [2, 5], [3, 9]], 8)).toEqual({ level: 2, atLeast: false });
    // A tie at the limit.
    expect(highest([[1, 1], [2, 5], [3, 9], [4, 9]], 9)).toEqual({ level: 2, atLeast: true });
    // A tie below the limit changes the answer only when no higher gem level is available.
    expect(highest([[1, 1], [2, 5], [3, 5]], 9)).toEqual({ level: 1, atLeast: true });
    expect(highest([[1, 1], [2, 5], [3, 5], [4, 9]], 9)).toEqual({ level: 4, atLeast: false });
    // A tie above the limit.
    expect(highest([[1, 1], [2, 9], [3, 9]], 8)).toEqual({ level: 1, atLeast: false });
    // No level, and a tie with no level below it.
    expect(highest([[1, 5]], 4)).toEqual({ level: null, atLeast: false });
    expect(highest([[1, 1], [2, 1]], 4)).toEqual({ level: null, atLeast: true });
  });

  it("says if a gem level is available", () => {
    const levels = new Map([[1, 1], [2, 5], [3, 9], [4, 9], [5, 12]]);
    expect([1, 2, 3, 4, 5, 6].map((level) => gemLevelState(levels, level, 9))).toEqual(["yes", "yes", "not known", "not known", "no", "not known"]);
    expect([3, 4, 5].map((level) => gemLevelState(levels, level, 12))).toEqual(["yes", "yes", "yes"]);
  });

  it("reads the acts and the gems from the data", () => {
    const area = (name: string, area_level: number, is_town = false) => ({ name, act: 1, area_level, is_town });
    // The order of the acts is by number. The list of acts has no fixed length.
    expect([...actAreaLevels({ G10_1: area("a", 70), G2_1: area("b", 20), G2_2: area("c", 25), G2_town: area("d", 30, true), G2_3: area("[DNT] e", 40), H2_1: area("f", 50) })]).toEqual([[2, 25], [10, 70]]);
    const gem = (id: string): string => `Metadata/Items/Gems/${id}`;
    const found = uncutGemLevels({ [gem("SkillGemUncut")]: { drop_level: 4 }, [gem("SkillGemUncutQuest1")]: { drop_level: 1 }, [gem("SkillGemUncut2")]: { drop_level: 4 }, [gem("ReservationGemUncut4")]: { drop_level: 11 } });
    expect(found).toEqual({ skill: new Map([[2, 4]]), support: new Map(), spirit: new Map([[4, 11]]) });
    expect(() => uncutGemLevels({ [gem("SkillGemUncut2")]: {} })).toThrow("drop_level is not a number");
  });
});

describe("the build stops when the data and the list do not agree", () => {
  const build = (data: Partial<CampaignSources>, list: Partial<CampaignList> = {}) => () => buildCampaign({ ...sources, ...data }, { ...CAMPAIGN_LIST, ...list });
  const withNode = (hash: number, change: object) => ({ nodes: { ...sources.nodes, [hash]: { ...sources.nodes[hash]!, ...change } } });
  const withArea = (id: string, change: object) => ({ areas: { ...sources.areas, [id]: { ...sources.areas[id]!, ...change } } });
  const without = <T,>(records: Readonly<Record<string, T>>, key: string): Record<string, T> => Object.fromEntries(Object.entries(records).filter(([id]) => id !== key));
  const withReward = (name: string, change: Partial<FixedReward>) => ({ rewards: CAMPAIGN_LIST.rewards.map((reward) => (reward.name === name ? ({ ...reward, ...change } as RewardEntry) : reward)) });

  it("does not stop with no change", () => {
    expect(build({})()).toEqual(campaign);
  });

  it("stops for a different patch", () => {
    expect(build({ patch: "1.0.2" })).toThrow("Campaign rewards: the snapshot set has patch 1.0.2, but the reviewed list is for patch 1.0.1. Review the list again.");
  });

  it("stops for a node that is new, missing or two times in the list", () => {
    expect(build({ nodes: { ...sources.nodes, 99999: { id: "QuestFlagRewardPassiveNew", name: "New", stats: {} } } })).toThrow("the node New (99999) is new. It is not in the reviewed list.");
    expect(build({ nodes: without(sources.nodes, "46213") })).toThrow("the node Gembloom Skull (46213) is missing in the data.");
    expect(build(withNode(46213, { id: "other" }))).toThrow("the node Gembloom Skull (46213) is missing in the data.");
    expect(build({}, { rewards: [...CAMPAIGN_LIST.rewards, CAMPAIGN_LIST.rewards[0]!] })).toThrow("the node Head of the Winter Wolf (34570) is in the list more than one time.");
  });

  it("stops for an option or a point source that is two times in the list, and for an act reward with no place", () => {
    const relics = choices.find(({ name }) => name === "Clan Relics")!;
    const twice = (reward: RewardEntry): RewardEntry => (reward.name === "Venom Draught" && reward.kind === "choice" ? { ...reward, options: [...reward.options, relics.options[0]!] } : reward);
    expect(build({}, { rewards: CAMPAIGN_LIST.rewards.map(twice) })).toThrow("the option 59392 of Clan Relics is in the list more than one time.");
    expect(build({}, { pointSources: [...CAMPAIGN_LIST.pointSources, CAMPAIGN_LIST.pointSources[0]!] })).toThrow("the point source Crowbell is in the list more than one time.");
    expect(build({}, withReward("Gembloom Skull", { places: [] }))).toThrow("the reward Gembloom Skull of Act 1 has no place.");
  });

  it("stops for a different name or stat of a node, also for a choice with stats", () => {
    expect(build(withNode(46213, { name: "Skull" }))).toThrow('the node 46213 has the name "Skull" in the data and "Gembloom Skull" in the list.');
    expect(build(withNode(46213, { stats: { base_spirit: 40 } }))).toThrow('the node Gembloom Skull (46213) has the stats [["base_spirit",40]] in the data and [["base_spirit",30]] in the list.');
    expect(build(withNode(46213, { stats: {} }))).toThrow("Gembloom Skull (46213) has the stats []");
    expect(build(withNode(22820, { stats: { base_spirit: 1 } }))).toThrow('the node Clan Relics (22820) has the stats [["base_spirit",1]] in the data and [] in the list.');
  });

  it("stops for a different or missing option name", () => {
    expect(build({ optionNames: { ...sources.optionNames, 59392: "Relic" } })).toThrow('the option 59392 of Clan Relics has the name "Relic" in the data and "Kabala Clan Relic" in the list.');
    expect(build({ optionNames: without(sources.optionNames, "59392") })).toThrow("the option 59392 of Clan Relics has the name nothing in the data");
  });

  it("stops for an area that is missing, or has a different name or act", () => {
    expect(build({ areas: without(sources.areas, "G1_2") })).toThrow("the area G1_2 of Head of the Winter Wolf is not in the data.");
    expect(build(withArea("G1_2", { name: "Field" }))).toThrow('the area G1_2 of Head of the Winter Wolf has the name "Field" in the data and "Clearfell" in the list.');
    expect(build(withArea("G1_2", { act: 2 }))).toThrow("the area G1_2 of Head of the Winter Wolf is in Act 2 in the data and in Act 1 in the list.");
    // The second place of a reward, and the place of a passive point.
    expect(build(withArea("G4_5_1", { name: "Prison" }))).toThrow("the area G4_5_1 of Goddess of Justice");
    expect(build(withArea("G6_5", { act: 5 }))).toThrow("the area G6_5 of Oriana is in Act 5 in the data");
  });

  it("stops for a number in a text that is not in the stats", () => {
    expect(build({}, withReward("Gembloom Skull", { lines: ["+40 to Spirit"] }))).toThrow("the text of Gembloom Skull has the numbers 40, but its stats have 30.");
    expect(build({}, withReward("Medved's Boon", { lines: ["5% increased maximum Life"] }))).toThrow("the text of Medved's Boon has the numbers 5, but its stats have 5, 5.");
  });

  it("stops for a stat that is not in the effect map", () => {
    // The list and the data agree, but the state cannot add the stat.
    const stats = { new_stat: 30 };
    expect(build(withNode(46213, { stats }), withReward("Gembloom Skull", { stats }))).toThrow('the stat "new_stat" of Gembloom Skull is not in the effect map.');
  });

  it("stops when the acts of the data and of the list are different", () => {
    expect(build({ areaLevels: new Map([...sources.areaLevels, [7, 70]]) })).toThrow("the list has no resistance penalty for Act 7.");
    expect(build({ areaLevels: new Map([...sources.areaLevels].filter(([act]) => act !== 6)) })).toThrow("Act 6 of Oriana is not in the data.");
  });
});

describe("the page data", () => {
  it("has the texts of each act, and obeys the page schema", () => {
    const page = campaignPage(campaign);
    expect(campaignPageSchema.parse(page)).toEqual(page);
    expect(page.acts.map(({ act }) => act)).toEqual(ACTS);
    const total = (act: number, name: string): string => page.acts[act - 1]!.totals.find((row) => row.name === name)!.text;
    // The gem levels are only in the engine (D-117).
    expect(JSON.stringify(page)).not.toMatch(/gem level/i);
    expect(ACTS.map((act) => total(act, "Maximum Life"))).toEqual(["+20", "+20", "+20", "+20", "+20 and 5% increased", "+20 and 5% increased"]);
    expect(ACTS.map((act) => total(act, "Maximum Mana"))).toEqual(["No bonus", "No bonus", "No bonus", "5% increased", "5% increased", "5% increased"]);
    expect(ACTS.map((act) => total(act, "Resistance penalty").split(" ")[0])).toEqual(["0%", "-10%", "-20%", "-30%", "-40%", "-50%"]);
    expect(total(3, "Resistance penalty")).toBe("-20% to Fire, Cold and Lightning Resistance. It grows when you enter each new act: 0%, -10%, -20%, -30%, -40%, -50%.");
    const resistance = (name: string): string[] => ACTS.map((act) => total(act, `${name} Resistance`).split(" ")[0]!);
    expect(resistance("Fire")).toEqual(["0%", "-10%", "-10%", "-20%", "-30%", "-40%"]);
    expect(resistance("Cold")).toEqual(["+10%", "0%", "-10%", "-20%", "-30%", "-40%"]);
    expect(resistance("Lightning")).toEqual(["0%", "0%", "-10%", "-20%", "-30%", "-40%"]);
    expect(total(2, "Cold Resistance")).toBe("0% (rewards +10%, penalty -10%)");
    const choices = page.acts.flatMap(({ rewards }) => rewards.flatMap(({ name, effects, options }) => (options.length > 0 && effects.length === 0 ? [name] : [])));
    expect(choices).toEqual(["Clan Relics", "Venom Draught", "Karui Lesson", "Tattoo of Tawhoa", "Tattoo of Tasalio", "Tattoo of Ngamahu", "Goddess of Justice"]);
  });

  it("does not use the old file of quest rewards", () => {
    for (const folder of ["campaign", "guide", "preview"]) {
      const path = new URL(`../${folder}/`, import.meta.url);
      for (const file of readdirSync(path).filter((name) => !name.endsWith(".test.ts"))) expect(readFileSync(new URL(file, path), "utf8"), file).not.toContain("QuestRewards");
    }
  });
});
