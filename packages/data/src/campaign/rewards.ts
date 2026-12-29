// The reviewed list of the campaign rewards (D-115): the facts that the pinned data does not have, and the expected values of the facts that it has.
// campaign.ts compares the list with the pinned data and stops for each difference. A new patch needs a new review of the list.

/** The effects that the state adds. All other effects are only text. */
export const EFFECTS = [
  "spirit", "fireResistance", "coldResistance", "lightningResistance", "flatLife", "increasedLife", "increasedMana",
  "strength", "dexterity", "intelligence", "charmSlots",
] as const;
export type Effect = (typeof EFFECTS)[number];
export type Effects = Readonly<Partial<Record<Effect, number>>>;

/** The effects of each stat of a fixed node. */
export const STAT_EFFECTS: Readonly<Record<string, readonly Effect[]>> = {
  base_spirit: ["spirit"],
  "base_fire_damage_resistance_%": ["fireResistance"],
  "base_cold_damage_resistance_%": ["coldResistance"],
  "base_lightning_damage_resistance_%": ["lightningResistance"],
  "base_resist_all_elements_%": ["fireResistance", "coldResistance", "lightningResistance"],
  base_maximum_life: ["flatLife"],
  "maximum_life_+%": ["increasedLife"],
  "maximum_mana_+%": ["increasedMana"],
};

export interface Place {
  areaId: string;
  areaName: string;
  /** The enemy or the object in the area. */
  detail?: string;
  /** The source of this place, when the sources do not agree. */
  source?: string;
}

export interface RewardOption {
  hash: number;
  name: string;
  lines: readonly string[];
  effects: Effects;
}

interface RewardBase {
  /** null: an endgame reward. It is in no act. */
  act: number | null;
  /** The hash of the passive node. */
  hash: number;
  name: string;
  /** More than one place: the sources do not agree. */
  places: readonly Place[];
}
export interface FixedReward extends RewardBase {
  kind: "fixed";
  stats: Readonly<Record<string, number>>;
  lines: readonly string[];
}
export interface ChoiceReward extends RewardBase {
  kind: "choice";
  options: readonly RewardOption[];
}
export type RewardEntry = FixedReward | ChoiceReward;

export interface PointSource {
  act: number;
  name: string;
  points: number;
  /** null: after the end of the campaign, in no area. */
  place: Place | null;
}

/** The sources of one group of facts. */
export interface FactGroup {
  /** The name of the group on the page. */
  facts: string;
  evidence: "COMMUNITY EVIDENCE";
  sources: readonly { name: string; at: string }[];
  /** The date on which a person read these sources, when it is not the date of the list. */
  readOn?: string;
}

/** A trial that gives ascendancy points in the campaign. */
export interface AscendancyPointSource {
  act: number;
  name: string;
  points: number;
}

export interface CampaignList {
  /** The patch label of the snapshot set. */
  patch: string;
  /** The date on which a person read the community sources. */
  readOn: string;
  community: readonly FactGroup[];
  rewards: readonly RewardEntry[];
  pointSources: readonly PointSource[];
  /** The other ascendancy points come in the endgame, so they are not here. */
  ascendancyPointSources: readonly AscendancyPointSource[];
  /** Act to the penalty to Fire, Cold and Lightning Resistance, in %. It changes when the player enters the act (IN-GAME OBSERVATION of the owner, 2026-12-25). */
  resistancePenalty: ReadonlyMap<number, number>;
}

const place = (areaId: string, areaName: string, detail?: string): Place => ({ areaId, areaName, ...(detail === undefined ? {} : { detail }) });
const fixed = (act: number | null, at: Place | null, name: string, hash: number, stats: FixedReward["stats"], ...lines: string[]): FixedReward =>
  ({ kind: "fixed", act, hash, name, places: at === null ? [] : [at], stats, lines });
const choice = (act: number, places: readonly Place[], name: string, hash: number, options: readonly RewardOption[]): ChoiceReward =>
  ({ kind: "choice", act, hash, name, places, options });
const option = (name: string, hash: number, effects: Effects, ...lines: string[]): RewardOption => ({ hash, name, lines, effects });
const twoPoints = (act: number, name: string, at: Place | null): PointSource => ({ act, name, points: 2, place: at });

const MAXROLL = { name: "Maxroll", at: "https://maxroll.gg/poe2/getting-started/permanent-stats-from-campaign" };
const MAXROLL_TRIALS = { name: "Maxroll", at: "https://maxroll.gg/poe2/getting-started/trials-of-ascendancy" };
const POE2DB = { name: "poe2db", at: "https://poe2db.tw/us/Quest" };
const pathOfBuilding = (at: string): FactGroup["sources"][number] => ({ name: "Path of Building", at: `PathOfBuilding-PoE2, ${at}` });

export const CAMPAIGN_LIST: CampaignList = {
  patch: "1.0.1",
  // The review for 1.0.1 found no change: the quest nodes, the options and the areas of the list are equal in the data of 1.0.0 and 1.0.1, and the patch notes name no reward.
  // The date stays, because no person read the community sources again.
  readOn: "2026-12-24",
  community: [
    { facts: "Places of the rewards, and the enemies there", evidence: "COMMUNITY EVIDENCE", sources: [POE2DB, MAXROLL] },
    { facts: "Names and places of the passive points", evidence: "COMMUNITY EVIDENCE", sources: [MAXROLL] },
    { facts: "Number of passive points", evidence: "COMMUNITY EVIDENCE", sources: [MAXROLL, pathOfBuilding("commit a88756563")] },
    { facts: "Number of ascendancy points", evidence: "COMMUNITY EVIDENCE", sources: [MAXROLL_TRIALS], readOn: "2026-12-29" },
    { facts: "Points for each level", evidence: "COMMUNITY EVIDENCE", sources: [pathOfBuilding("Build.lua at cce19dded")] },
    { facts: "Resistance penalty", evidence: "COMMUNITY EVIDENCE", sources: [pathOfBuilding("ConfigOptions.lua at cce19dded")] },
  ],
  // VERIFIED DATA (repoe-poe2 at a81cb433): the names, the hashes and the stats. The places are in the groups above.
  // VERIFIED DATA (ggg-skilltree at 1a72b08b, the official tree): the names, the hashes and the lines of the 12 fixed rewards, and the hashes and the lines of
  // the 15 options (field variantEffects of the choice nodes; the order of the lines can be different). It has no names for the options or the areas.
  // Second check for the values of the options, COMMUNITY EVIDENCE: Path of Building (src/TreeData/1_0/tree.json at cce19dded), poe2db and Maxroll.
  rewards: [
    fixed(1, place("G1_2", "Clearfell", "Beira"), "Head of the Winter Wolf", 34570, { "base_cold_damage_resistance_%": 10 }, "+10% to Cold Resistance"),
    fixed(1, place("G1_12", "Freythorn", "King in the Mists"), "Gembloom Skull", 46213, { base_spirit: 30 }, "+30 to Spirit"),
    fixed(1, place("G1_15", "Ogham Manor", "Candlemass"), "Candlemass' Essence", 17386, { base_maximum_life: 20 }, "+20 to maximum Life"),
    choice(2, [place("G2_6", "Valley of the Titans")], "Clan Relics", 22820, [
      option("Kabala Clan Relic", 59392, { charmSlots: 1 }, "+1 Charm Slot", "30% increased Charm Charges gained"),
      option("Sun Clan Relic", 53229, { charmSlots: 1 }, "+1 Charm Slot", "30% increased Charm Effect Duration"),
    ]),
    fixed(2, place("G2_9_2", "The Spires of Deshar", "Shrine"), "Sisters of Garukhan", 49308, { "base_lightning_damage_resistance_%": 10 }, "+10% to Lightning Resistance"),
    choice(3, [place("G3_4", "The Venom Crypts")], "Venom Draught", 52660, [
      option("Venom Draught of Stone", 51539, {}, "25% increased Stun Threshold"),
      option("Venom Draught of the Veil", 1322, {}, "30% increased Elemental Ailment Threshold"),
      option("Venom Draught of Clarity", 23584, {}, "25% increased Mana Regeneration Rate"),
    ]),
    fixed(3, place("G3_6_1", "Jiquani's Machinarium", "Blackjaw"), "The Flame Core", 49123, { "base_fire_damage_resistance_%": 10 }, "+10% to Fire Resistance"),
    fixed(3, place("G3_7", "The Azak Bog", "Ignagduk"), "Gemrot Skull", 14354, { base_spirit: 30 }, "+30 to Spirit"),
    choice(4, [place("G4_3_1", "Whakapanu Island", "Great White One")], "Karui Lesson", 61963, [
      option("Kaom's Lesson", 53541, {}, "30% increased Armour, Evasion and Energy Shield"),
      option("Rakiata's Lesson", 28333, {}, "+15% of Armour also applies to Elemental Damage", "Gain Deflection Rating equal to 12% of Evasion Rating", "12% faster start of Energy Shield Recharge"),
    ]),
    fixed(4, place("G4_4_1", "Eye of Hinekora"), "Eye of Hinekora", 9654, { "maximum_mana_+%": 5 }, "5% increased maximum Mana"),
    choice(4, [place("G4_4_2", "Halls of the Dead", "Tests")], "Tattoo of Tawhoa", 30762, [
      option("Dexterity Tattoo of Tawhoa", 27836, { dexterity: 5 }, "+5 to Dexterity"),
      option("Lightning Tattoo of Tawhoa", 24890, { lightningResistance: 5 }, "+5% to Lightning Resistance"),
    ]),
    choice(4, [place("G4_4_2", "Halls of the Dead", "Tests")], "Tattoo of Tasalio", 61559, [
      option("Intelligence Tattoo of Tasalio", 29191, { intelligence: 5 }, "+5 to Intelligence"),
      option("Cold Tattoo of Tasalio", 37405, { coldResistance: 5 }, "+5% to Cold Resistance"),
    ]),
    choice(4, [place("G4_4_2", "Halls of the Dead", "Tests")], "Tattoo of Ngamahu", 7855, [
      option("Strength Tattoo of Ngamahu", 28411, { strength: 5 }, "+5 to Strength"),
      option("Fire Tattoo of Ngamahu", 47471, { fireResistance: 5 }, "+5% to Fire Resistance"),
    ]),
    choice(4, [{ ...place("G4_5_2", "Solitary Confinement"), source: POE2DB.name }, { ...place("G4_5_1", "Abandoned Prison"), source: MAXROLL.name }], "Goddess of Justice", 64768, [
      option("Goddess of Justice", 37114, {}, "30% increased Life Recovery from Flasks"),
      option("Goddess of Justice", 57480, {}, "30% increased Mana Recovery from Flasks"),
    ]),
    fixed(5, place("G5_3_1", "The Cisterns"), "Mysterious Vial", 48343, { "maximum_life_+%": 5 }, "5% increased maximum Life"),
    fixed(5, place("G5_8_2", "Blighted Crypt"), "Gemcrust Skull", 55625, { base_spirit: 40 }, "+40 to Spirit"),
    // Expedition, in the endgame. These are only for the check of the nodes.
    fixed(null, null, "Vorana's Boon", 44745, { "base_resist_all_elements_%": 5 }, "+5% to all Elemental Resistances"),
    fixed(null, null, "Uhtred's Boon", 7753, { base_spirit: 10 }, "+10 to Spirit"),
    fixed(null, null, "Medved's Boon", 57906, { "maximum_life_+%": 5, "maximum_mana_+%": 5 }, "5% increased maximum Life", "5% increased maximum Mana"),
  ],
  pointSources: [
    twoPoints(1, "Crowbell", place("G1_11", "Hunting Grounds")),
    twoPoints(1, "Una's Lute", place("G1_13_1", "Ogham Farmlands")),
    twoPoints(2, "Kabala", place("G2_4_1", "Keth")),
    twoPoints(2, "Final Letter", place("G2_8", "Deshar")),
    twoPoints(3, "Mighty Silverfist", place("G3_3", "Jungle Ruins")),
    twoPoints(3, "Sacrificial Heart", place("G3_16", "Aggorat")),
    twoPoints(4, "Dark Mists", place("G4_2_2", "Journey's End")),
    twoPoints(4, "Yama", place("G4_4_3", "Trial of the Ancestors")),
    twoPoints(5, "Dear Veronica", place("G5_6", "The Grand Arena")),
    twoPoints(5, "Armando", place("G5_4", "Den of Pleasure")),
    twoPoints(6, "Oriana", place("G6_5", "Oriana's Dream")),
    twoPoints(6, "Doryani", null),
  ],
  // The source says that the trial of Act 4 is not in the game yet. It names no trial for the Acts 5 and 6.
  ascendancyPointSources: [
    { act: 2, name: "Trial of the Sekhemas", points: 2 },
    { act: 3, name: "Trial of Chaos", points: 2 },
  ],
  resistancePenalty: new Map([[1, 0], [2, -10], [3, -20], [4, -30], [5, -40], [6, -50]]),
};
