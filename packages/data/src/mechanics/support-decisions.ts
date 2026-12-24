// The reviewed lists for the support rules in supports.ts. The entries are decisions by hand from the patch notes, the text and the stats of the support.
// Each list is sorted by support ID. Names are not a key: four supports have the name Elemental Penetration.
// A line number is a line of the patch notes 1.0.0. They are not in Git, so a person must check them by hand.

import type { Ailment, DamageType, SkillChange, State } from "./ailments.js";

/** VERIFIED DATA is for the pinned snapshots and the patch notes. The live game was not checked. */
export type EvidenceLabel = "VERIFIED DATA" | "COMMUNITY EVIDENCE" | "UNVERIFIED";

/** The patch notes are above the data: Alignment I and II still have a crafting level in the data. */
export interface ObtainDecision {
  supportId: string;
  name: string;
  decision: "no" | "not known";
  lines: readonly number[];
  reason: string;
}

const REMOVED = "The patch notes say \"Can no longer be obtained\".";
const NO_VOLATILITY = "The patch notes say \"The Volatility buff is no longer obtainable\".";
const removed = (supportId: string, name: string, line: number): ObtainDecision => ({ supportId, name, decision: "no", lines: [line], reason: REMOVED });

export const OBTAIN_DECISIONS: readonly ObtainDecision[] = [
  removed("Metadata/Items/Gem/SupportGemAdmixture", "Admixture", 2271),
  removed("Metadata/Items/Gem/SupportGemAlignment", "Alignment I", 2279),
  removed("Metadata/Items/Gem/SupportGemAlignmentThree", "Alignment III", 2279),
  removed("Metadata/Items/Gem/SupportGemAlignmentTwo", "Alignment II", 2279),
  removed("Metadata/Items/Gem/SupportGemAncestralUrgencyThree", "Urgent Totems III", 2677),
  removed("Metadata/Items/Gem/SupportGemBarbsThree", "Barbs III", 2303),
  removed("Metadata/Items/Gem/SupportGemBlindside", "Blindside", 2321),
  removed("Metadata/Items/Gem/SupportGemBranchingFissures", "Branching Fissures I", 2329),
  removed("Metadata/Items/Gem/SupportGemBranchingFissuresTwo", "Branching Fissures II", 2329),
  removed("Metadata/Items/Gem/SupportGemCatharsis", "Catharsis", 2351),
  removed("Metadata/Items/Gem/SupportGemCathasBrilliance", "Catha's Brilliance", 2349),
  removed("Metadata/Items/Gem/SupportGemCommiserate", "Commiserate", 2365),
  removed("Metadata/Items/Gem/SupportGemCracklingBarrier", "Crackling Barrier", 2377),
  removed("Metadata/Items/Gem/SupportGemDomainThree", "Persistent Ground III", 2537),
  removed("Metadata/Items/Gem/SupportGemExcise", "Excise", 2429),
  removed("Metadata/Items/Gem/SupportGemExecrate", "Execrate", 2431),
  removed("Metadata/Items/Gem/SupportGemIncision", "Incision", 2489),
  removed("Metadata/Items/Gem/SupportGemInterludeThree", "Remnant Potency III", 2599),
  removed("Metadata/Items/Gem/SupportGemIronwood", "Reinforced Totems I", 2593),
  removed("Metadata/Items/Gem/SupportGemIronwoodTwo", "Reinforced Totems II", 2593),
  removed("Metadata/Items/Gem/SupportGemReach", "Overreach", 2529),
  removed("Metadata/Items/Gem/SupportGemSyzygy", "Syzygy", 2657),
  removed("Metadata/Items/Gem/SupportGemUpwelling", "Upwelling I", 2675),
  removed("Metadata/Items/Gem/SupportGemUpwellingTwo", "Upwelling II", 2675),
  { supportId: "Metadata/Items/Gem/SupportGemVolatilePower", name: "Volatile Power", decision: "no", lines: [1102], reason: `${NO_VOLATILITY} The support gems for it are deleted.` },
  { supportId: "Metadata/Items/Gem/SupportGemVolatility", name: "Volatility", decision: "no", lines: [1102, 2685], reason: `${REMOVED} ${NO_VOLATILITY}` },
  { supportId: "Metadata/Items/Gems/SupportGemAccelerationThree", name: "Ballistics", decision: "not known", lines: [2565], reason: "Line 2565 says that Projectile Acceleration III can no longer be obtained. No record has this name. This record can be the same support with a new name, but the patch notes do not say so." },
  removed("Metadata/Items/Gems/SupportGemBountyTwo", "Bounty II", 2325),
  removed("Metadata/Items/Gems/SupportGemBrutusBrain", "Brutus' Brain", 2343),
  removed("Metadata/Items/Gems/SupportGemColdPenetration", "Elemental Penetration", 2359),
  removed("Metadata/Items/Gems/SupportGemEnvenom", "Poison I", 2547),
  removed("Metadata/Items/Gems/SupportGemEnvenomThree", "Poison III", 2547),
  removed("Metadata/Items/Gems/SupportGemEnvenomTwo", "Poison II", 2547),
  removed("Metadata/Items/Gems/SupportGemFirePenetration", "Elemental Penetration", 2441),
  removed("Metadata/Items/Gems/SupportGemFirePenetrationTwo", "Fire Penetration II", 2443),
  removed("Metadata/Items/Gems/SupportGemInevitableCritical", "Inexorable Critical", 2491),
  { supportId: "Metadata/Items/Gems/SupportGemInevitableCriticalTwo", name: "Avowed Inexorable Critical", decision: "not known", lines: [2493], reason: "Line 2493 says that Inexorable Critical II can no longer be obtained. No record has this name. This record can be the same support with a new name, but the patch notes do not say so." },
  removed("Metadata/Items/Gems/SupportGemLacerate", "Bleed I", 2315),
  removed("Metadata/Items/Gems/SupportGemLacerateFour", "Bleed IV", 2315),
  removed("Metadata/Items/Gems/SupportGemLacerateThree", "Bleed III", 2315),
  removed("Metadata/Items/Gems/SupportGemLacerateTwo", "Bleed II", 2315),
  removed("Metadata/Items/Gems/SupportGemLightningPenetration", "Elemental Penetration", 2503),
  { supportId: "Metadata/Items/Gems/SupportGemMartialTempoThree", name: "Frantic Rapid Attacks", decision: "not known", lines: [2581, 2583], reason: "Line 2581 says that Rapid Attacks III can no longer be obtained. Line 2583 says that it has been renamed to Frantic Rapid Attacks." },
  removed("Metadata/Items/Gems/SupportGemPinThree", "Pin III", 2543),
  removed("Metadata/Items/Gems/SupportGemPinTwo", "Pin II", 2541),
  removed("Metadata/Items/Gems/SupportGemPinpointCritical", "Pinpoint Critical", 2545),
  removed("Metadata/Items/Gems/SupportGemPracticalMagicTwo", "Practical Magic II", 2555),
  removed("Metadata/Items/Gems/SupportGemRendingApex", "Rending Apex", 2601),
  removed("Metadata/Items/Gems/SupportGemSplinter", "Armour Break", 2289),
  removed("Metadata/Items/Gems/SupportGemSplinterThree", "Armour Break III", 2289),
  removed("Metadata/Items/Gems/SupportGemSplinterTwo", "Armour Break II", 2289),
];

/** The categories of a support that has no record in Gems.json of Path of Building. */
export interface CategoryDecision {
  supportId: string;
  name: string;
  categories: readonly string[];
  label: EvidenceLabel;
  source: string;
}

export const CATEGORY_DECISIONS: readonly CategoryDecision[] = [
  { supportId: "Metadata/Items/Gem/SupportGemBreakEndurance", name: "Break Endurance", categories: ["Break Endurance"], label: "VERIFIED DATA", source: "Patch notes, line 2289: Armour Break I, II and III \"now have the same family as Break Endurance\". Gems.json gives them this category." },
  { supportId: "Metadata/Items/Gems/SupportGemBreakPosture", name: "Break Posture", categories: ["Break Posture"], label: "COMMUNITY EVIDENCE", source: "https://poe2db.tw/us/Break_Posture, read on 2026-12-24" },
];

/** Does the support give a global benefit while a persistent skill that reserves Spirit is active? */
export interface GlobalBenefitDecision {
  supportId: string;
  name: string;
  decision: State;
  /** A part of the text of the support or of its stats. */
  quote: string;
  reason: string;
}

const WHILE_ACTIVE = "The benefit is for you, your Presence or your Minions. It applies while a Supported Skill is active.";
const benefit = (supportId: string, name: string, quote: string): GlobalBenefitDecision => ({ supportId, name, decision: "yes", quote, reason: WHILE_ACTIVE });

export const GLOBAL_BENEFIT_DECISIONS: readonly GlobalBenefitDecision[] = [
  benefit("Metadata/Items/Gem/SupportGemArbitersReach", "Arbiter's Reach", "Supports Persistent Buff Skills, causing you periodically grant Guard to allies in your Presence while the Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemCoolHeaded", "Cool Headed", "Supports Persistent Buff Skills, causing Ignite applied to you to last for a shorter duration while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemDireStrike", "Direstrike I", "Supports Persistent Buff Skills, causing you to deal increased Attack damage while on Low Life while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemDireStrikeTwo", "Direstrike II", "Supports Persistent Buff Skills, causing you to deal increased Attack damage while on Low Life while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemHerDeclaration", "Her Declaration", "Supports Persistent Buff Skills, causing targets that enter your Presence to become Intimidated while the Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemMysticism", "Mysticism I", "Supports Persistent Buff Skills, causing you to deal more Spell damage while on full Energy Shield while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemMysticismTwo", "Mysticism II", "Supports Persistent Buff Skills, causing you to deal more Spell damage while on full Energy Shield while the Supported Skill is active."),
  { supportId: "Metadata/Items/Gem/SupportGemRefraction", name: "Refraction I", decision: "not known", quote: "causing those affected by Auras they create to gain Refractive Plating", reason: "The benefit comes from the area of the Banner. The text does not say \"while a Supported Skill is active\". The data does not show if the game counts this as a global benefit." },
  { supportId: "Metadata/Items/Gem/SupportGemRefractionThree", name: "Subjugation", decision: "not known", quote: "causing enemies within their area to have lowered Elemental Resistances", reason: "The effect is on enemies in the area of the Banner. The text does not say \"while a Supported Skill is active\". The data does not show if the game counts this as a global benefit." },
  { supportId: "Metadata/Items/Gem/SupportGemRefractionTwo", name: "Refraction II", decision: "not known", quote: "causing those affected by Auras they create to gain Refractive Plating", reason: "The benefit comes from the area of the Banner. The text does not say \"while a Supported Skill is active\". The data does not show if the game counts this as a global benefit." },
  benefit("Metadata/Items/Gem/SupportGemSeraphsHeart", "Seraph's Heart", "Supports Persistent Buff Skills, providing a chance for targets to calculate their Hits as though your Resistances were 90% while the Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemStrongHearted", "Strong Hearted", "Supports Persistent Buff Skills, causing Shock applied to you to last for a shorter duration while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemThornskin", "Thornskin I", "Supports Persistent Buff Skills, causing you to deal increased Thorns damage while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemThornskinTwo", "Thornskin II", "Supports Persistent Buff Skills, causing you to deal increased Thorns damage while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemUpwelling", "Upwelling I", "Supports Persistent Buff Skills, causing your Minions to deal increased damage while you are not on full Mana while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemUpwellingTwo", "Upwelling II", "Supports Persistent Buff Skills, causing your Minions to deal increased damage while you are not on full Mana while the Supported Skill is active."),
  benefit("Metadata/Items/Gem/SupportGemWarmBlooded", "Warm Blooded", "Supports Persistent Buff Skills, causing Freeze applied to you to last for a shorter duration while the Supported Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemAtmosphericMana", "Atmospheric Mana", "Insufficient Mana doesn't prevent casting or Triggering Spells if you reached Low Mana Recently while a Supported Skill is active"),
  benefit("Metadata/Items/Gems/SupportGemCannibalism", "Cannibalism I", "Supports Persistent Buff Skills, causing you to recover Life on kill while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemCannibalismTwo", "Cannibalism II", "Supports Persistent Buff Skills, causing you to recover Life on kill while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemClarity", "Clarity I", "Supports Persistent Buff Skills, causing you to gain increased Mana Regeneration while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemClarityTwo", "Clarity II", "Supports Persistent Buff Skills, causing you to gain increased Mana Regeneration while the Skill is active."),
  { supportId: "Metadata/Items/Gems/SupportGemHealingRunes", name: "Healing Runes", decision: "not known", quote: "causing you to lose Runic Ward and heal nearby allies based on the Ward lost", reason: "The healing repeats, but the text does not say \"while a Supported Skill is active\". The data does not show if the game counts this as a global benefit." },
  benefit("Metadata/Items/Gems/SupportGemHerbalism", "Herbalism I", "Supports Persistent Buff Skills, causing you to gain increased Life recovery from Flasks while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemHerbalismTwo", "Herbalism II", "Supports Persistent Buff Skills, causing you to gain increased Life recovery from Flasks while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemPrecision", "Precision I", "Supports Persistent Buff Skills, causing you to gain increased Accuracy while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemPrecisionTwo", "Precision II", "Supports Persistent Buff Skills, causing you to gain increased Accuracy while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemPuppetMaster", "Puppet Master I", "Supports Persistent Buff Skills, granting you a chance to gain a Puppet Master stack when one of your Minions is Revived while the Supported Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemPuppetMasterTwo", "Puppet Master II", "Supports Persistent Buff Skills, granting you a chance to gain a Puppet Master stack when one of your Minions is Revived while the Supported Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemVitality", "Vitality I", "Supports Persistent Buff Skills, causing you to gain Life Regeneration while the Skill is active."),
  benefit("Metadata/Items/Gems/SupportGemVitalityTwo", "Vitality II", "Supports Persistent Buff Skills, causing you to gain Life Regeneration while the Skill is active."),
];

/** The text of the support limits it more than its types do. The types alone cannot say that the support can support the skill. */
export interface TextLimitDecision {
  supportId: string;
  name: string;
  /** A supported part with this active skill type meets the text. Without it, no type in the data can show this. */
  provenBy?: string;
  /** Weapon type IDs. When the setup gives its weapons, they settle the answer: each one must be in this list. */
  weapons?: readonly string[];
  /** A part of the text of the support. */
  quote: string;
  reason: string;
}

/** Keyword Bladed in data/keywords.json: "Swords, Axes, and Daggers have blades." */
const BLADED = {
  weapons: ["One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "Dagger"],
  quote: "Supports Melee Attacks that Hit and are made with Bladed weapons",
  reason: "The text needs a Bladed weapon: a Sword, an Axe or a Dagger (keyword Bladed). The types do not show the weapon.",
};

const HITS = { provenBy: "Hit", reason: "The text needs a skill that Hits. The type rule does not ask for this, and no supported part has the type Hit." };

const MELEE_ATTACK = { provenBy: "Attack", reason: "The text needs a Melee Attack. The type rule asks only for Melee, and no supported part has the type Attack." };

export const TEXT_LIMIT_DECISIONS: readonly TextLimitDecision[] = [
  { supportId: "Metadata/Items/Gem/SupportGemArbitersIgnition", name: "Arbiter's Ignition", provenBy: "Fire", quote: "Supports Fire Spells, causing you to gain Elemental Archon", reason: "The text needs a Fire Spell. The type rule asks only for a Spell that Hits, and no supported part has the type Fire." },
  { supportId: "Metadata/Items/Gem/SupportGemBreachlordsRift", name: "Breachlord's Rift", quote: "Supports any Skill that Hits", ...HITS },
  { supportId: "Metadata/Items/Gem/SupportGemConsideredCasting", name: "Considered Casting", quote: "Supports Spell Skills that Hit and you cast yourself", ...HITS },
  { supportId: "Metadata/Items/Gem/SupportGemDefyTwo", name: "Defy II", quote: "Supports Attacks you use yourself that Hit", ...HITS },
  { supportId: "Metadata/Items/Gem/SupportGemDesperation", name: "Desperation", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gem/SupportGemGroundingRod", name: "Grounding Rod", quote: "Supports Attacks which Hit", ...HITS },
  { supportId: "Metadata/Items/Gem/SupportGemMedvedsFelling", name: "Medved's Felling", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gem/SupportGemRally", name: "Rally", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gem/SupportGemUnsteadyTempo", name: "Unsteady Tempo", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gem/SupportGemUnyielding", name: "Unyielding", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gems/SupportGemComboFinisher", name: "Combo Finisher I", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gems/SupportGemComboFinisherTwo", name: "Combo Finisher II", quote: "Supports Melee Attacks you use yourself", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gems/SupportGemFrenzyOnDismember", name: "Frenzied Slicing", ...BLADED },
  { supportId: "Metadata/Items/Gems/SupportGemHeavySwing", name: "Heavy Swing", quote: "Supports Melee Attacks, boosting", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gems/SupportGemHyrrisDraw", name: "Hyrri's Draw", provenBy: "Bow", quote: "Supports Bow Attacks, making them fire extra Projectiles", reason: "The text needs a Bow Attack. The type rule asks only for a Projectile Attack, and no supported part has the type Bow." },
  { supportId: "Metadata/Items/Gems/SupportGemRageThree", name: "Rage III", quote: "Supports Melee Attacks, causing", ...MELEE_ATTACK },
  { supportId: "Metadata/Items/Gems/SupportGemSharpenedBlades", name: "Sharpened Blades", ...BLADED },
  { supportId: "Metadata/Items/Gems/SupportGemWindBlades", name: "Wind Blades", ...BLADED },
];

type WithoutParts<T> = T extends unknown ? Omit<T, "parts"> : never;
export type SupportChange = WithoutParts<SkillChange>;

/** How a support changes the damage or the ailments of the skill, when a stat alone cannot say it. */
export interface DamageChangeDecision {
  supportId: string;
  name: string;
  /** The stats that this decision answers. */
  stats: readonly string[];
  /** "not known": the data cannot settle it. "changes" then has the possible changes. */
  decision: "changes" | "no change" | "not known";
  changes: readonly SupportChange[];
  /** The changes apply only to a part with one of these active skill types. */
  partTypes?: readonly string[];
  /** The skill must cause this ailment first. */
  needs?: Ailment;
  /** The effect is a Buff for the player or for allies. The result for a part that the support does not support is "not known". */
  reachesOtherParts?: true;
  /** A part cannot meet the condition when a support of this part, or the part itself, has one of these stats. */
  blockedBy?: readonly string[];
  /** Only the stat sets of the part with this stat count for "blockedBy". */
  blockedSets?: string;
  /** Only a part with one of these active skill types can meet the condition. */
  metByTypes?: readonly string[];
  /** More changes, in addition to the sure ones. The data does not show if they occur. A blocked part can also have them. */
  possible?: { changes: readonly SupportChange[]; reason: string };
  /** A part of the text of the support or of its stats. */
  quote: string;
  reason: string;
}

const gain = (to: DamageType, percent: number, condition: string | null): SupportChange => ({ kind: "gain as extra", from: "All", to, percent, step: "other", condition });
const added = (to: DamageType, condition: string): SupportChange => ({ kind: "added damage", to, condition });
const cause = (ailment: Ailment, condition: string | null, note: string): SupportChange => ({ kind: "cause", ailment, condition, note });
/** The Minions of the skill cause it, not the hits of the skill. */
const byMinions = (ailment: Ailment, condition: string | null, note: string): SupportChange => ({ kind: "cause", ailment, condition, note, minionsOnly: true });
const NO_DAMAGE: readonly SupportChange[] = (["Physical", "Lightning", "Fire", "Cold", "Chaos"] as const).map((damage) => ({ kind: "remove damage", damage, condition: null }));
/** Incision is a Debuff on the target ("chance to be inflicted with Bleeding when Hit"). */
const INCISION: SupportChange = { kind: "chance", ailment: "Bleeding", onTarget: true, condition: "The target must have Incision from an earlier Hit." };
/** A Modifier of a Monster can give any extra damage and any chance. */
const ANY_MODIFIER: readonly SupportChange[] = [
  ...(["Physical", "Lightning", "Fire", "Cold", "Chaos"] as const).map((to) => gain(to, 1, null)),
  { kind: "chance", ailment: "Poison", condition: null },
  { kind: "chance", ailment: "Bleeding", condition: null },
];

/** Plain gains, stops, removed damage and chances are not in this list. The rule in supports.ts reads them from the stats. */
export const DAMAGE_CHANGE_DECISIONS: readonly DamageChangeDecision[] = [
  { supportId: "Metadata/Items/Gem/SupportGemAmanamusTithe", name: "Amanamu's Tithe", stats: ["chance_%_to_gain_abyssal_modifier_for_20_sec_on_cull"], decision: "not known", changes: ANY_MODIFIER, reachesOtherParts: true, quote: "Gain an Abyssal Monster Modifier for 20 seconds when Supported Skills Cull an Enemy", reason: "The Modifier depends on the Monster. The data of the support does not name it." },
  { supportId: "Metadata/Items/Gem/SupportGemAmbrosia", name: "Ambrosia I", stats: ["gain_%_damage_as_lighting_per_mana_flask_charge_consumed"], decision: "changes", changes: [gain("Lightning", 2, "The skill must consume Mana Flask charges.")], quote: "Supported Skills Gain 2% of Damage as extra Lightning Damage per Mana Flask charge consumed", reason: "The damage needs Mana Flask charges." },
  { supportId: "Metadata/Items/Gem/SupportGemAmbrosiaTwo", name: "Ambrosia II", stats: ["gain_%_damage_as_lighting_per_mana_flask_charge_consumed"], decision: "changes", changes: [gain("Lightning", 1, "The skill must consume Mana Flask charges.")], quote: "Supported Skills Gain 1% of Damage as extra Lightning Damage per Mana Flask charge consumed", reason: "The damage needs Mana Flask charges." },
  { supportId: "Metadata/Items/Gem/SupportGemArbitersIgnition", name: "Arbiter's Ignition", stats: ["gain_archon_elemental_when_you_ignite_enemy_chance_%"], decision: "not known", changes: [{ kind: "remove damage", damage: "Physical", condition: null }, { kind: "remove damage", damage: "Chaos", condition: null }], partTypes: ["Spell"], needs: "Ignite", reachesOtherParts: true, quote: "Gain Elemental Archon when you Ignite an Enemy", reason: "The keyword ElementalArchon says that your Spells then deal no Non-Elemental Damage. The Buff is active only for a part of the time." },
  { supportId: "Metadata/Items/Gem/SupportGemCathasBrilliance", name: "Catha's Brilliance", stats: ["support_minions_ignite_for_%_max_life"], decision: "changes", changes: [byMinions("Ignite", "Only the Minions of the skill cause it.", "The Minions Ignite enemies near them.")], quote: "Minions from Supported Skills Ignite Enemies within a radius of", reason: "The Ignite depends on the Life of the Minion and not on the damage of a hit." },
  { supportId: "Metadata/Items/Gem/SupportGemChaoticFreeze", name: "Chaotic Freeze", stats: ["support_chaotic_freeze_dots_allow_enemies_to_be_frozen_by_chaos_damage"], decision: "changes", changes: [{ kind: "also causes", damage: "Chaos", ailment: "Freeze", condition: "The target must take damage over time from this skill." }], reachesOtherParts: true, quote: "Chaos damage Contributes to Freeze buildup for Hits against targets taking damage over time from Supported Skills", reason: "The text is for hits from any source, thus also for the hits of the skill." },
  { supportId: "Metadata/Items/Gem/SupportGemChargedShots", name: "Charged Shots I", stats: ["support_charged_shots_%_damage_to_gain_as_lightning"], decision: "changes", changes: [gain("Lightning", 30, "The shot must be a Charged Shot, one of every three shots.")], quote: "Charged Shots with Supported Skills Gain 30% of Damage as extra Lightning Damage", reason: "Only the Charged Shots gain the damage." },
  { supportId: "Metadata/Items/Gem/SupportGemChargedShotsTwo", name: "Charged Shots II", stats: ["support_charged_shots_%_damage_to_gain_as_lightning"], decision: "changes", changes: [gain("Lightning", 60, "The shot must be a Charged Shot, one of every three shots.")], quote: "Charged Shots with Supported Skills Gain 60% of Damage as extra Lightning Damage", reason: "Only the Charged Shots gain the damage." },
  { supportId: "Metadata/Items/Gem/SupportGemCommandment", name: "Commandment", stats: ["support_minion_damage_with_non_command_skills_+%_final"], decision: "no change", changes: [], quote: "Supported Minions deal 100% less Damage with non-command Skills", reason: "It changes only the damage of the Minions. The ailment rule does not read this damage, so the result for a Minion stays \"not known\"." },
  { supportId: "Metadata/Items/Gem/SupportGemCrazedMinionsTwo", name: "From the Icy Brink", stats: ["support_crazed_minions_non_skill_base_all_damage_%_to_gain_as_cold_if_revived_recently", "support_crazed_minions_minion_non_skill_base_physical_damage_%_to_convert_to_cold_if_revived_recently"], decision: "no change", changes: [], quote: "Supported Minions Convert 100% of Physical Damage to Cold Damage if they have Revived Recently", reason: "It changes only the damage of the Minions. The ailment rule does not read this damage, so the result for a Minion stays \"not known\"." },
  { supportId: "Metadata/Items/Gem/SupportGemEmbitter", name: "Embitter", stats: ["all_damage_gained_as_cold_instead"], decision: "changes", changes: [{ kind: "gains become Cold", condition: null }], quote: "If Supported Skills would gain extra Damage of any Type other than Cold, they gain extra Cold Damage instead", reason: "It changes each gain of the skill and of the other supports. It does not change converted or added damage." },
  { supportId: "Metadata/Items/Gem/SupportGemFlamepierce", name: "Innocence's Ambition", stats: ["flamepierce_minimum_added_fire_damage_if_pierced_ignited_enemy", "flamepierce_maximum_added_fire_damage_if_pierced_ignited_enemy"], decision: "changes", changes: [added("Fire", "The projectile must first Pierce an Ignited enemy.")], quote: "Projectiles from Supported Skills deal 20 to 30 added Fire Damage if they Pierce an Ignited enemy", reason: "The added damage needs an Ignited enemy." },
  { supportId: "Metadata/Items/Gem/SupportGemFreezefork", name: "Sin's Lament", stats: ["freezefork_minimum_added_cold_damage_if_forked_from_frozen_enemy", "freezefork_maximum_added_cold_damage_if_forked_from_frozen_enemy"], decision: "changes", changes: [added("Cold", "The projectile must first Fork from a Frozen enemy.")], blockedBy: ["projectiles_cannot_fork"], blockedSets: "base_is_projectile",
    possible: { changes: [added("Cold", "The projectile must first Fork from a Frozen enemy.")], reason: "The support text says that the projectiles always Fork from a Frozen target. A stat of the skill says that its projectiles cannot Fork. The data does not show which one wins." },
    quote: "Projectiles from Supported Skills deal 40 to 60 added Cold Damage after Forking", reason: "The added damage needs a Frozen enemy." },
  {
    supportId: "Metadata/Items/Gem/SupportGemHoarfrost", name: "Hoarfrost", stats: ["ice_crystals_are_hoarfrost"], decision: "changes",
    changes: [{ kind: "no hit", stat: "is_ice_crystal_explosion", condition: null }, cause("Chill", null, "The chilling areas Chill the enemies in them.")],
    // Only Grim Pillars has this stat. Its first hit is the eruption of the spears, and the text of the skill calls them Ice-Crystal spears.
    possible: { changes: [{ kind: "no hit", stat: "grim_pillars_number_of_pillars_to_create", condition: null }], reason: "The spears that hit are Ice Crystals. The data does not show if they still erupt and hit when the skill creates chilling areas instead." },
    quote: "Supported Skills create chilling areas which deal Cold damage over time instead of creating Ice Crystals.",
    reason: "With no Ice Crystal there is no explosion that hits (keyword IceCrystals: \"When destroyed, Ice Crystals will deal Cold damage in an area\"). Damage over time is not a hit, so the areas do not Freeze.",
  },
  { supportId: "Metadata/Items/Gem/SupportGemIncision", name: "Incision", stats: ["apply_X_incision_on_hit"], decision: "changes", changes: [INCISION], partTypes: ["Hit"], reachesOtherParts: true, quote: "Hits from Supported Skills inflict Incision", reason: "The keyword Incision gives the target 10% chance to be inflicted with Bleeding when Hit, for each stack." },
  { supportId: "Metadata/Items/Gem/SupportGemInnervate", name: "Innervate", stats: ["support_innervate_buff_grant_%_added_lightning_attack_damage"], decision: "changes", changes: [gain("Lightning", 25, "The skill must first Shock or Electrocute a target.")], needs: "Shock", reachesOtherParts: true, quote: "Gain 25% of Damage as Lightning Damage for 5 seconds on Shocking or Electrocuting targets with Supported Skills", reason: "The skill must be able to Shock without this Buff. Each skill in the data that can Electrocute has Lightning damage." },
  { supportId: "Metadata/Items/Gem/SupportGemKurgalsLeash", name: "Kurgal's Leash", stats: ["gain_unholy_might_for_X_ms_on_command", "minion_gain_unholy_might_for_X_ms_on_command"], decision: "changes", changes: [gain("Chaos", 30, "You must Command the Minion first.")], reachesOtherParts: true, quote: "Gain Unholy Might for 15 seconds on Commanding Minions from Supported Skills", reason: "The keyword UnholyMight gives 30% of all damage as extra Chaos Damage." },
  { supportId: "Metadata/Items/Gem/SupportGemMalady", name: "Malady", stats: ["base_bleed_chance_is_poison_chance_instead", "base_poison_chance_is_bleed_chance_instead"], decision: "changes", changes: [{ kind: "swap chances", condition: null }], quote: "Chance to Poison with Supported Skills is calculated from their base chance to inflict Bleeding instead", reason: "The two base chances change places. The damage type that each ailment needs stays the same." },
  { supportId: "Metadata/Items/Gem/SupportGemPursuit", name: "Pursuit I", stats: ["support_advancing_assault_projectile_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Projectile"], quote: "Supported Skills deal no Projectile damage", reason: "The support needs a Melee part. If this part also has the type Projectile, the data does not show which hits are Projectile hits." },
  { supportId: "Metadata/Items/Gem/SupportGemPursuitThree", name: "Pursuit III", stats: ["support_advancing_assault_projectile_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Projectile"], quote: "Supported Skills deal no Projectile damage", reason: "The support needs a Melee part. If this part also has the type Projectile, the data does not show which hits are Projectile hits." },
  { supportId: "Metadata/Items/Gem/SupportGemPursuitTwo", name: "Pursuit II", stats: ["support_advancing_assault_projectile_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Projectile"], quote: "Supported Skills deal no Projectile damage", reason: "The support needs a Melee part. If this part also has the type Projectile, the data does not show which hits are Projectile hits." },
  { supportId: "Metadata/Items/Gem/SupportGemRetreat", name: "Retreat I", stats: ["support_retreating_assault_melee_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Melee"], quote: "Supported Skills deal no Melee damage", reason: "The support needs a Projectile part. If this part also has the type Melee, the data does not show which hits are Melee hits." },
  { supportId: "Metadata/Items/Gem/SupportGemRetreatThree", name: "Retreat III", stats: ["support_retreating_assault_melee_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Melee"], quote: "Supported Skills deal no Melee damage", reason: "The support needs a Projectile part. If this part also has the type Melee, the data does not show which hits are Melee hits." },
  { supportId: "Metadata/Items/Gem/SupportGemRetreatTwo", name: "Retreat II", stats: ["support_retreating_assault_melee_damage_+%_final"], decision: "not known", changes: NO_DAMAGE, partTypes: ["Melee"], quote: "Supported Skills deal no Melee damage", reason: "The support needs a Projectile part. If this part also has the type Melee, the data does not show which hits are Melee hits." },
  { supportId: "Metadata/Items/Gem/SupportGemShockingLeap", name: "Shocking Leap", stats: ["support_shocking_leap_create_shocked_ground_on_leap", "support_shocking_leap_shocked_ground_duration_ms"], decision: "changes", changes: [cause("Shock", "The skill must land a Critical Hit.", "The skill creates Shocked Ground.")], partTypes: ["Hit"], quote: "Supported Skills create Shocked Ground for 4 seconds when they Critically Hit", reason: "The Shocked Ground needs a Critical Hit." },
  { supportId: "Metadata/Items/Gem/SupportGemVerglas", name: "Verglas", stats: ["support_crystalshatter_buff_damage_%_gained_as_extra_cold_per_2000_crystal_life"], decision: "changes", changes: [gain("Cold", 1, "You must destroy an Ice Crystal.")], quote: "Destroying an Ice Crystal grants Supported Skills 1% of Damage Gained as extra Cold for 6 seconds", reason: "The damage needs a destroyed Ice Crystal." },
  { supportId: "Metadata/Items/Gem/SupportGemVolatilePower", name: "Volatile Power", stats: ["gain_X_volatility_on_empowered_skill_use"], decision: "no change", changes: [], quote: "Gain 5 Volatility on using Supported Skills while they are Empowered", reason: `${NO_VOLATILITY} Line 1102.` },
  { supportId: "Metadata/Items/Gem/SupportGemVolatility", name: "Volatility", stats: ["instability_on_critical_%_chance"], decision: "no change", changes: [], quote: "Supported Skills grant Volatility on Critical Hit", reason: `${NO_VOLATILITY} Line 1102.` },
  { supportId: "Metadata/Items/Gem/SupportGemVolt", name: "Volt", stats: ["support_static_charge_%_damage_gained_as_lightning_per_10_charge"], decision: "changes", changes: [gain("Lightning", 1, "The skill must consume Voltaic Charge.")], quote: "Supported Skills gain 1% of Damage as extra Lightning Damage per Voltaic Charge consumed", reason: "You get Voltaic Charge when you move." },
  { supportId: "Metadata/Items/Gems/SupportGemAtaluiBloodletting", name: "Atalui's Bloodletting", stats: ["gain_%_of_damage_as_physical_per_20_life_cost_up_to_40_%"], decision: "changes", changes: [gain("Physical", 2, "The Life cost of the skill must be 20 or more.")], quote: "Supported Skills Gain 2% of Damage as extra Physical Damage per 20 Life cost, up to 40%", reason: "The damage depends on the Life cost." },
  { supportId: "Metadata/Items/Gems/SupportGemBehead", name: "Behead I", stats: ["support_executioner_gain_one_rare_monster_mod_on_kill_ms"], decision: "not known", changes: ANY_MODIFIER, reachesOtherParts: true, quote: "Killing Blows from Supported Strike Skills against Rare monsters grant one of their Modifiers", reason: "The Modifier depends on the Monster. The data of the support does not name it." },
  { supportId: "Metadata/Items/Gems/SupportGemBeheadTwo", name: "Behead II", stats: ["support_executioner_gain_two_rare_monster_mod_on_kill_ms"], decision: "not known", changes: ANY_MODIFIER, reachesOtherParts: true, quote: "Killing Blows from Supported Strike Skills against Rare monsters grant two of their Modifiers", reason: "The Modifier depends on the Monster. The data of the support does not name it." },
  { supportId: "Metadata/Items/Gems/SupportGemBhatairsVengeance", name: "Bhatair's Vengeance", stats: ["supported_skill_grants_shatter_fang_to_you_and_allies_in_presence_for_base_X_ms_on_freeze"], decision: "changes", changes: [gain("Cold", 1, "The skill must first Freeze a target, and you must have Rage.")], needs: "Freeze", reachesOtherParts: true, quote: "you and Allies in your Presence gain 1% of Damage as Cold Damage for 15 seconds", reason: "The skill must be able to Freeze without this Buff." },
  { supportId: "Metadata/Items/Gems/SupportGemBitingFrostTwo", name: "Biting Frost II", stats: ["support_active_skill_consume_enemy_freeze_to_apply_chill"], decision: "changes", changes: [cause("Chill", "Another source must Freeze the target first.", "The skill Consumes the Freeze and Chills the target.")], quote: "Freezes Consumed by Supported Skills Chill the target", reason: "The skill cannot Freeze the target itself." },
  { supportId: "Metadata/Items/Gems/SupportGemBlazingCritical", name: "Blazing Critical", stats: ["support_blazing_crits_gain_%_fire_damage_with_attacks_on_critical_hit"], decision: "changes", changes: [gain("Fire", 15, "The skill must first land a Critical Hit.")], partTypes: ["Attack"], reachesOtherParts: true, quote: "Attacks Gain 15% of Damage as Fire Damage for 5 seconds on Critically Hitting with Supported Skills", reason: "The Buff is for all of your Attacks, thus also for the next use of the skill." },
  { supportId: "Metadata/Items/Gems/SupportGemBrutusBrain", name: "Brutus' Brain", stats: ["minions_deal_no_damage"], decision: "changes", changes: NO_DAMAGE.map((change) => ({ ...change, minionsOnly: true }) as SupportChange), quote: "Minions from Supported Skills deal no Damage", reason: "It removes only the damage of the Minions. The hits of the skill itself do not change." },
  { supportId: "Metadata/Items/Gems/SupportGemChanceToFreeze", name: "Chance to Freeze", stats: ["base_chance_to_freeze_%"], decision: "not known", changes: [cause("Freeze", null, "")], partTypes: ["Hit"], quote: "Supported Skills have 10% chance to Freeze", reason: "Freeze has a buildup and no chance (keyword Freeze). The data does not show what this old stat does now." },
  { supportId: "Metadata/Items/Gems/SupportGemCombustion", name: "Combustion", stats: ["support_fiery_demise_buff_grant_minimum_added_fire_damage", "support_fiery_demise_buff_grant_maximum_added_fire_damage"], decision: "changes", changes: [added("Fire", "The skill must first kill an enemy that it Ignited.")], partTypes: ["Attack"], needs: "Ignite", reachesOtherParts: true, quote: "Fire damage to Attacks for 8 seconds on Killing Enemies Ignited by Supported Skills", reason: "The skill must be able to Ignite without this Buff." },
  { supportId: "Metadata/Items/Gems/SupportGemCoursingCurrentTwo", name: "Shock Conduction II", stats: ["always_shock_wet_enemies"], decision: "not known", changes: [cause("Shock", null, "")], partTypes: ["Hit"], quote: "Hits from Supported Skills always Shock Drenched targets", reason: "The data does not show if a hit without Lightning damage can Shock a Drenched target." },
  { supportId: "Metadata/Items/Gems/SupportGemEinharsBeastrite", name: "Einhar's Beastrite", stats: ["support_executioner_gain_two_rare_monster_mod_on_kill_ms"], decision: "not known", changes: ANY_MODIFIER, reachesOtherParts: true, quote: "Killing Blows from Supported Strike Skills against Rare monsters grant two of their Modifiers", reason: "The Modifier depends on the Monster. The data of the support does not name it." },
  { supportId: "Metadata/Items/Gems/SupportGemFistOfKalguur", name: "Fist Of Kalguur", stats: ["runic_boosted_attack_damage_%_gained_as_physical"], decision: "changes", changes: [gain("Physical", 20, "The skill must spend Runic Ward to become Runically Boosted.")], quote: "Runically Boosted Skills Gain 20% of Damage as Extra Physical Damage", reason: "The damage needs Runic Ward." },
  { supportId: "Metadata/Items/Gems/SupportGemFontofAnger", name: "Font of Anger", stats: ["allies_in_font_of_anger_radius_non_skill_base_all_damage_%_to_gain_as_fire_with_attacks"], decision: "not known", changes: [gain("Fire", 15, null)], partTypes: ["Attack"], reachesOtherParts: true, quote: "Allies in Anger Fonts Gain 15% of Damage as extra Fire Damage with Attacks", reason: "The data does not show if the Totem itself is one of the Allies." },
  { supportId: "Metadata/Items/Gems/SupportGemFrostNexus", name: "Frost Nexus", stats: ["chilling_ice_create_chilled_ground_on_freeze_base_duration_ms"], decision: "changes", changes: [cause("Chill", "The skill must first Freeze an enemy.", "The skill creates Chilled Ground.")], needs: "Freeze", quote: "Supported Skills create Chilled Ground for 8 seconds when they Freeze an Enemy", reason: "The skill must be able to Freeze." },
  { supportId: "Metadata/Items/Gems/SupportGemIceBite", name: "Ice Bite I", stats: ["support_ice_bite_buff_grant_%_added_cold_attack_damage"], decision: "changes", changes: [gain("Cold", 25, "The skill must first Freeze a target.")], needs: "Freeze", reachesOtherParts: true, quote: "Ice Bite grants 25% of Damage Gained as Extra Cold Damage", reason: "The skill must be able to Freeze without this Buff." },
  { supportId: "Metadata/Items/Gems/SupportGemIceBiteTwo", name: "Ice Bite II", stats: ["support_ice_bite_buff_grant_%_added_cold_attack_damage"], decision: "changes", changes: [gain("Cold", 30, "The skill must first Freeze a target.")], needs: "Freeze", reachesOtherParts: true, quote: "Ice Bite grants 30% of Damage Gained as Extra Cold Damage", reason: "The skill must be able to Freeze without this Buff." },
  { supportId: "Metadata/Items/Gems/SupportGemImmolate", name: "Immolate", stats: ["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks_vs_burning_enemies"], decision: "changes", changes: [gain("Fire", 30, "The target must be Ignited by another source.")], partTypes: ["Attack"], quote: "Supported Attacks Gain 30% of Damage as extra Fire Damage against Ignited enemies", reason: "The skill cannot Ignite the target itself." },
  { supportId: "Metadata/Items/Gems/SupportGemInfernalLegion", name: "Infernal Legion I", stats: ["support_minions_ignite_for_%_max_life"], decision: "changes", changes: [byMinions("Ignite", "Only the Minions of the skill cause it.", "The Minions Ignite enemies near them.")], quote: "Minions from Supported Skills Ignite Enemies within a radius of", reason: "The Ignite depends on the Life of the Minion and not on the damage of a hit." },
  { supportId: "Metadata/Items/Gems/SupportGemInfernalLegionThree", name: "Infernal Legion III", stats: ["support_minions_ignite_for_%_max_life"], decision: "changes", changes: [byMinions("Ignite", "Only the Minions of the skill cause it.", "The Minions Ignite enemies near them.")], quote: "Minions from Supported Skills Ignite Enemies within a radius of", reason: "The Ignite depends on the Life of the Minion and not on the damage of a hit." },
  { supportId: "Metadata/Items/Gems/SupportGemInfernalLegionTwo", name: "Infernal Legion II", stats: ["support_minions_ignite_for_%_max_life"], decision: "changes", changes: [byMinions("Ignite", "Only the Minions of the skill cause it.", "The Minions Ignite enemies near them.")], quote: "Minions from Supported Skills Ignite Enemies within a radius of", reason: "The Ignite depends on the Life of the Minion and not on the damage of a hit." },
  { supportId: "Metadata/Items/Gems/SupportGemLacerateFour", name: "Bleed IV", stats: ["apply_X_incision_on_hit"], decision: "changes", changes: [INCISION], partTypes: ["Hit"], reachesOtherParts: true, quote: "Hits from Supported Skills inflict Incision", reason: "The keyword Incision gives the target 10% chance to be inflicted with Bleeding when Hit, for each stack. The stat cannot_cause_bleeding of this support stops the hits that it supports." },
  { supportId: "Metadata/Items/Gems/SupportGemOlrothsHubris", name: "Olroth's Hubris", stats: ["added_physical_damage_%_ward_cost", "added_cold_damage_%_ward_cost"], decision: "changes", changes: [added("Physical", "The skill must cost Runic Ward."), added("Cold", "The skill must cost Runic Ward.")], quote: "Supported Skills deal added Cold damage equal to 15% of Runic Ward cost", reason: "The added damage is a part of the Runic Ward cost." },
  { supportId: "Metadata/Items/Gems/SupportGemOverpoweringFury", name: "Overpowering Fury", stats: ["support_fury_buff_grant_%_added_physical_damage"], decision: "changes", blockedBy: ["cannot_cause_stun_but_allow_stun_buildup", "support_pin_buildup_pin_instead_of_stun"], metByTypes: ["Hit"], changes: [gain("Physical", 25, "The skill must first Heavily Stun a target.")], reachesOtherParts: true, quote: "Gain 25% of Damage as Physical Damage for 5 seconds on Heavy Stunning an enemy with Supported Skills", reason: "The Buff is for all of your damage." },
  { supportId: "Metadata/Items/Gems/SupportGemQuench", name: "Quench", stats: ["support_buried_blade_%_damage_to_gain_as_cold_when_consuming_frenzy_charges_for_chilled_ground", "support_chilly_blades_chilled_ground_duration_ms"], decision: "changes", changes: [gain("Cold", 20, "The skill must consume a Frenzy Charge."), cause("Chill", "The skill must consume a Frenzy Charge.", "The Buried Blade creates Chilled Ground.")], blockedBy: ["cannot_consume_power_frenzy_endurance_charges"], quote: "Supported Skills Gain 20% of Damage as Extra Cold Damage if a Frenzy Charge was Consumed", reason: "The damage and the Chilled Ground need a Frenzy Charge." },
  { supportId: "Metadata/Items/Gems/SupportGemRunicInfusion", name: "Runic Infusion", stats: ["added_physical_damage_%_ward_cost"], decision: "changes", changes: [added("Physical", "The skill must cost Runic Ward.")], quote: "Supported Skills deal added Physical damage equal to 25% of Runic Ward cost", reason: "The added damage is a part of the Runic Ward cost." },
  { supportId: "Metadata/Items/Gems/SupportGemSandstorm", name: "Sandstorm", stats: ["sand_disk_non_skill_physical_damage_%_to_gain_as_lightning"], decision: "changes", changes: [gain("Lightning", 30, "Only the Sand Disks of the skill deal this damage.")], quote: "Sand Disks created by Supported Skills Gain 30% of damage as extra Lightning damage", reason: "The other hits of the skill do not gain the damage." },
  { supportId: "Metadata/Items/Gems/SupportGemSharpenedBlades", name: "Sharpened Blades", stats: ["sharpened_blades_gain_%_of_damage_as_physical_on_slicing"], decision: "changes", changes: [gain("Physical", 10, "The skill must first Dismember a target.")], reachesOtherParts: true, quote: "Honed Edge grants 10% of damage Gained as Physical damage", reason: "The Buff is for all of your damage." },
  { supportId: "Metadata/Items/Gems/SupportGemSpreadingFrost", name: "Spreading Frost", stats: ["base_freezing_enemy_chills_enemies_in_radius"], decision: "changes", changes: [cause("Chill", "The skill must first Freeze an enemy.", "The Freeze Chills the enemies near the target.")], needs: "Freeze", quote: "Supported Skills Chill Enemies in 2 metre radius when Freezing an Enemy", reason: "The skill must be able to Freeze." },
  { supportId: "Metadata/Items/Gems/SupportGemStunforged", name: "Stunforged", stats: ["support_stunforged_gain_X_forged_in_flame_on_striking_anvil_enemy", "support_stunforged_gain_X_forged_in_flame_on_striking_rare_anvil_enemy", "support_stunforged_gain_X_forged_in_flame_on_striking_unique_anvil_enemy"], decision: "changes", changes: [gain("Fire", 25, "The skill must first get Forged in Flame.")], partTypes: ["Slam"], reachesOtherParts: true, quote: "Targets grant Forged in Flame when Heavily Stunned by Supported Skills", reason: "The keyword ForgedInFlame gives 25% of damage as Extra Fire Damage to a Slam. A Strike that is not a Slam gains nothing." },
  { supportId: "Metadata/Items/Gems/SupportGemThrillOfTheKill", name: "Thrill of the Kill I", stats: ["support_thrill_of_the_kill_buff_grant_%_added_lightning_damage"], decision: "changes", changes: [gain("Lightning", 25, "The skill must first Cull a Shocked or Electrocuted target.")], reachesOtherParts: true, quote: "Thrill of the Kill Buff grants 25% of Damage Gained as extra Lightning Damage", reason: "Another source can Shock the target." },
  { supportId: "Metadata/Items/Gems/SupportGemThrillOfTheKillTwo", name: "Thrill of the Kill II", stats: ["support_thrill_of_the_kill_buff_grant_%_added_lightning_damage"], decision: "changes", changes: [gain("Lightning", 25, "The skill must first Cull a Shocked or Electrocuted target.")], reachesOtherParts: true, quote: "Thrill of the Kill Buff grants 25% of Damage Gained as extra Lightning Damage", reason: "Another source can Shock the target." },
];
