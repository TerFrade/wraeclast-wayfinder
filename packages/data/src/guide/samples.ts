// The two sample builds and the reviewed list of their supports (D-110). They are decisions by hand. sample-guides.ts checks them with the pinned data.
// A choice uses an ID, because some names have more than one record.

const gem = (id: string): string => `Metadata/Items/Gems/${id}`;
/** Some records are in this folder. */
const newGem = (id: string): string => `Metadata/Items/Gem/${id}`;

/** COMMUNITY EVIDENCE, read on 2026-12-24: https://poe2db.tw/us/Act_1 and https://poe2db.tw/us/Act_2. The pages name no patch. */
export const ACT_END_AREA_LEVELS: Readonly<Record<number, number>> = { 1: 15, 2: 31 };

/** The first choice, and an alternative that can change how the skill plays. */
export type SupportPair = readonly [first: string, alternative: string];

export interface SampleSkillInput {
  id: string;
  /** For a temporary skill: the main skill of the next act that replaces it. */
  replacedBy?: string;
  /** One pair for each support socket. */
  supports: readonly [SupportPair, SupportPair];
}

export interface SampleActInput {
  act: number;
  /** The main skill and the second skill. */
  skills: readonly [SampleSkillInput, SampleSkillInput];
  /** How the skills work together. Each quote is a part of the text of its skill. */
  together: { text: string; quotes: readonly { skillId: string; text: string }[] };
}

export interface SampleInput {
  id: string;
  name: string;
  characterClass: string;
  /** A weapon type ID. null: the skills have no weapon need. */
  weapon: string | null;
  acts: readonly SampleActInput[];
}

const SPARK = gem("SkillGemSpark");
const FLAME_WALL = gem("SkillGemFlameWall");
const ORB_OF_STORMS = gem("SkillGemOrbOfStorms");
const BLOODIED_BLADE = gem("SkillGemBloodiedBlade");
const EARTHREND = gem("SkillGemEarthrend");
const CYCLONE = newGem("SkillGemCyclone");
const RENDING_DASH = gem("SkillGemRendingDash");

const ARCANE_SURGE = gem("SupportGemArcaneSurge");
const BRUTALITY_1 = gem("SupportGemBrutality");
const BRUTALITY_2 = gem("SupportGemBrutalityTwo");
const CHAIN_1 = gem("SupportGemChain");
const CONCENTRATED_AREA = gem("SupportGemConcentratedEffect");
const CONSIDERED_CASTING = newGem("SupportGemConsideredCasting");
const CONTROLLED_DESTRUCTION = gem("SupportGemControlledDestruction");
const DISMEMBER_1 = gem("SupportGemDismember");
const EFFICIENCY_1 = gem("SupportGemInspiration");
const EXECUTE_1 = gem("SupportGemExecute");
const FORTRESS_1 = gem("SupportGemFortress");
const GALVANISING_BLADES_1 = gem("SupportGemGalvanisingBlades");
const HOURGLASS = gem("SupportGemHourglass");
const IMPALING_BLADE_1 = gem("SupportGemImpalingBlade");
const LIGHTNING_ATTUNEMENT = gem("SupportGemLightningInfusion");
const LIVING_LIGHTNING_1 = newGem("SupportGemLivingLightning");
const MAGNIFIED_AREA_1 = gem("SupportGemMagnifiedEffect");
const MOMENTUM = gem("SupportGemMomentum");
const OVERABUNDANCE_1 = gem("SupportGemOverabundance");
const PROLONGED_DURATION_1 = gem("SupportGemPersistence");
const RAPID_ATTACKS_1 = gem("SupportGemMartialTempo");
const RAPID_CASTING_1 = gem("SupportGemArcaneTempo");
const SECOND_WIND_1 = gem("SupportGemSecondWind");
const SHARPENED_BLADES = gem("SupportGemSharpenedBlades");
const UNLEASH = gem("SupportGemUnleash");
const UPHEAVAL = newGem("SupportGemUpheaval");
const VAMPIRISM = gem("SupportGemVampirism");

export const SAMPLES: readonly SampleInput[] = [
  {
    id: "spark",
    name: "Sorceress with Spark",
    characterClass: "Sorceress",
    weapon: null,
    acts: [
      {
        act: 1,
        skills: [
          { id: SPARK, supports: [[ARCANE_SURGE, UNLEASH], [CONTROLLED_DESTRUCTION, CHAIN_1]] },
          { id: FLAME_WALL, supports: [[PROLONGED_DURATION_1, EFFICIENCY_1], [RAPID_CASTING_1, FORTRESS_1]] },
        ],
        together: {
          text: "Cast Spark through Flame Wall, so that its projectiles deal added Fire damage.",
          quotes: [{ skillId: FLAME_WALL, text: "Any Projectiles fired through the wall by you and Allies deal added Fire damage." }],
        },
      },
      {
        act: 2,
        skills: [
          { id: SPARK, supports: [[CONSIDERED_CASTING, UNLEASH], [LIVING_LIGHTNING_1, CHAIN_1]] },
          { id: ORB_OF_STORMS, supports: [[OVERABUNDANCE_1, HOURGLASS], [LIGHTNING_ATTUNEMENT, MAGNIFIED_AREA_1]] },
        ],
        together: {
          text: "When you cast Spark near Orb of Storms, the orb also fires a bolt.",
          quotes: [{ skillId: ORB_OF_STORMS, text: "Fires a bolt every 4 seconds, and when you cast a Spell near the Orb" }],
        },
      },
    ],
  },
  {
    id: "cyclone",
    name: "Duelist with Cyclone",
    characterClass: "Duelist",
    weapon: "Two Hand Sword",
    acts: [
      {
        act: 1,
        skills: [
          { id: BLOODIED_BLADE, replacedBy: CYCLONE, supports: [[RAPID_ATTACKS_1, VAMPIRISM], [BRUTALITY_1, IMPALING_BLADE_1]] },
          { id: EARTHREND, supports: [[UPHEAVAL, GALVANISING_BLADES_1], [MAGNIFIED_AREA_1, EXECUTE_1]] },
        ],
        together: {
          text: "Hold down Bloodied Blade to enter Ready Stance, and then use Earthrend to create a series of blades.",
          quotes: [
            { skillId: BLOODIED_BLADE, text: "Holding down the Skill places you in Ready Stance" },
            { skillId: EARTHREND, text: "If used from Ready Stance, instead create a series of blades along the length of the fissure." },
          ],
        },
      },
      {
        act: 2,
        skills: [
          { id: CYCLONE, supports: [[BRUTALITY_2, MOMENTUM], [MAGNIFIED_AREA_1, CONCENTRATED_AREA]] },
          { id: RENDING_DASH, supports: [[SHARPENED_BLADES, DISMEMBER_1], [MAGNIFIED_AREA_1, SECOND_WIND_1]] },
        ],
        together: {
          text: "With Sharpened Blades, Rending Dash gives you Honed Edge for 8 seconds when it Dismembers a target. This Buff stays on you when you use Cyclone.",
          quotes: [{ skillId: RENDING_DASH, text: "Killing Blows Dismember targets" }],
        },
      },
    ],
  },
];

/**
 * Each stat line of the support is in one group. A support with no stat line has a part of its description.
 * A cost multiplier is not in this list: it comes from the data.
 */
export interface ReviewedSupport {
  supportId: string;
  name: string;
  gains: readonly string[];
  costs: readonly string[];
  howItWorks: readonly string[];
}

const reviewed = (supportId: string, name: string, gains: readonly string[], costs: readonly string[] = [], howItWorks: readonly string[] = []): ReviewedSupport => ({ supportId, name, gains, costs, howItWorks });

/** There is no word rule for other supports: "less" can be a cost ("30% less Damage") or a gain ("30% less Cost"). */
export const REVIEWED_SUPPORTS: readonly ReviewedSupport[] = [
  reviewed(ARCANE_SURGE, "Arcane Surge", ["Gain Arcane Surge after Spending a total of 40% of your Maximum Mana on Supported Skills"]),
  reviewed(BRUTALITY_1, "Brutality I", ["Supported Skills Gain 25% of Damage as Extra Physical Damage"], ["Supported Skills deal 50% less Elemental Damage"]),
  reviewed(BRUTALITY_2, "Brutality II", ["Supported Skills Gain 30% of Damage as Extra Physical Damage"], ["Supported Skills deal 50% less Elemental Damage"]),
  reviewed(CHAIN_1, "Chain I", ["Supported Skills Chain +1 times"], ["Supported Skills deal 30% less Hit damage after Chaining"]),
  reviewed(CONCENTRATED_AREA, "Concentrated Area", ["Supported Skills deal 30% more Area Damage"], ["Supported Skills have 50% less Area of Effect"]),
  reviewed(CONSIDERED_CASTING, "Considered Casting", ["Supported Spells deal 35% more Damage"], ["Supported Spell Skills have 15% less Cast Speed"]),
  reviewed(CONTROLLED_DESTRUCTION, "Controlled Destruction", ["Supported Spells deal 30% more Hit Damage"], ["Supported Skills cannot deal Critical Hits"]),
  reviewed(DISMEMBER_1, "Dismember I", ["Supported Skills Trigger Flesh Chunks when they Dismember a target"]),
  reviewed(EFFICIENCY_1, "Efficiency I", ["Supported Skills have 30% less Cost"]),
  reviewed(EXECUTE_1, "Execute I", ["Supported Skills deal 40% more Damage with Hits against Enemies that are on Low Life"]),
  reviewed(FORTRESS_1, "Fortress I", [], ["Supported Skills deal 40% less damage with Hits"], ["Walls from Supported Skills are created in a Circle instead"]),
  reviewed(GALVANISING_BLADES_1, "Galvanising Blades I", ["You and Allies deal 3% more Melee damage with Melee Weapons per Supported Buried Blade within 2 metres, up to a maximum of 5 Blades"]),
  reviewed(HOURGLASS, "Hourglass", ["Supported Skills deal 30% more Damage"], ["Supported Skills have a Cooldown of 10 seconds"]),
  reviewed(IMPALING_BLADE_1, "Impaling Blade I", ["Supports Strikes you use yourself, causing a gigantic sword to periodically erupt from the earth on Hitting a target in front of you."]),
  reviewed(LIGHTNING_ATTUNEMENT, "Lightning Attunement", ["Supported Skills Gain 25% of Damage as Extra Lightning Damage"], ["Supported Skills deal 50% less Cold and Fire Damage"]),
  reviewed(LIVING_LIGHTNING_1, "Living Lightning I", ["Supported Skill Triggers Living Lightning on dealing Lightning Damage Hits"]),
  reviewed(MAGNIFIED_AREA_1, "Magnified Area I", ["Supported Skills have 35% increased Area of Effect"]),
  reviewed(MOMENTUM, "Momentum", ["After moving at least 2 metres during a single use of a Supported Skill, the rest of that use deals 40% more Damage"]),
  reviewed(OVERABUNDANCE_1, "Overabundance I", ["Supported Skills have +1 to Limit"], ["Supported Skills have 50% less Skill Effect Duration"]),
  reviewed(PROLONGED_DURATION_1, "Prolonged Duration I", ["Supported Skills have 30% more Skill Effect Duration"]),
  reviewed(RAPID_ATTACKS_1, "Rapid Attacks I", ["Supported Skills have 15% increased Attack Speed"]),
  reviewed(RAPID_CASTING_1, "Rapid Casting I", ["Supported Skills have 15% increased Cast Speed"]),
  reviewed(SECOND_WIND_1, "Second Wind I", ["Supported Skills have twice as many Cooldown Uses"], ["Supported Skills have 50% less Cooldown Recovery Rate"]),
  reviewed(SHARPENED_BLADES, "Sharpened Blades", ["Gain Honed Edge for 8 seconds when a Supported Skill Dismembers a target", "Honed Edge grants 10% of damage Gained as Physical damage"], [], ["Maximum 3 Honed Edge"]),
  reviewed(UNLEASH, "Unleash", ["Supported Skills Repeat 1 time per Seal broken"], ["Supported Skills deal 50% less Damage when Repeating"], ["Supported Skills have a maximum of 2 Seals", "Supported Spells gain a Seal every 200% of cast time"]),
  reviewed(UPHEAVAL, "Upheaval", ["Supported Skills create an additional fissure"], ["Supported Skills deal 20% less Damage", "Supported Skills have 20% less Skill Speed"]),
  reviewed(VAMPIRISM, "Vampirism", ["Supported Skills are Vampirically Boosted once every 6 seconds"]),
];
