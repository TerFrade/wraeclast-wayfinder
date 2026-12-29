// The reviewed list of the Path of Building (PoB) trial (decision 8 of docs/phases/04.6-brief.md). A person made it for the 72 setups of the trial.
// An effect with no entry counts as missing. Delete or change an entry only with new evidence.

import type { DamageType } from "./expected.js";
import type { SettingValue } from "./settings.js";

/**
 * What proves the answer:
 * - "game text": a text of the skill or the stat in the pinned data.
 * - "pinned data": a value in the pinned data.
 * - "PoB source": a file of the pinned PoB commit.
 * - "support on and off": the values change as the text of the support says (check 3).
 * - "name only": the game shows no text for the stat. A name is no proof, so the answer is always "not known".
 */
export type Basis = "game text" | "pinned data" | "PoB source" | "support on and off" | "name only";

export interface Review {
  /** "off": a condition that is off in our setups. It is an assumption. */
  answer: "no effect on our values" | "calculated in a different place" | "off" | "missing" | "not known";
  basis: Basis;
  reason: string;
}

const none = (basis: Basis, reason: string): Review => ({ answer: "no effect on our values", basis, reason });
const elsewhere = (basis: Basis, reason: string): Review => ({ answer: "calculated in a different place", basis, reason });
const off = (basis: Basis, reason: string): Review => ({ answer: "off", basis, reason });
const missing = (basis: Basis, reason: string): Review => ({ answer: "missing", basis, reason });
const notKnown = (basis: Basis, reason: string): Review => ({ answer: "not known", basis, reason });
/** The same answer for a group of stats. The test checks that the pinned data has no text for these stats. */
const nameOnly = (subject: string, ...stats: readonly string[]): Record<string, Review> =>
  Object.fromEntries(stats.map((stat) => [stat, notKnown("name only", `The game shows no text for this stat. The name is about ${subject}. A name is no proof.`)]));

const arcaneSurge = elsewhere("support on and off", "PoB has the setting buffArcaneSurge. It is off, and check 3 proves its effect.");
const livingLightning = missing("game text", "The support triggers Living Lightning. PoB does not add its damage.");
const galvanising = missing("game text", "More Melee damage for each Buried Blade that is near. PoB has no entry for it.");
const honedEdge = missing("game text", "The Buff Honed Edge gives extra Physical damage. PoB has no entry for it.");
const orbBolts = missing("game text", "The Orb decides how many bolts fire. PoB counts one hit for each cast.");
const frenzy = none("game text", "The skill gives Frenzy Charges when it kills. A charge is not one of our values.");
const bloodLoss = off("game text", "The enemy loses more Life only if it has Blood Loss. Our enemy has none.");
const stance = off("game text", "It applies only after a use from Blood Stance or Sand Stance.");

/** Check 1: a stat of a skill or a support that has no entry, or an empty entry, in the stat map of PoB. */
export const REVIEWED_STATS: Readonly<Record<string, Review>> = {
  ...nameOnly("movement during the use", "movement_speed_acceleration_+%_per_second_while_performing_action", "movement_speed_while_performing_action_locked_duration_%"),
  ...nameOnly(
    "how the skill finds its target or its place",
    "action_allows_dynamic_namelock_update",
    "active_skill_override_turn_duration_ms",
    "arc_chain_distance",
    "base_melee_dash_range",
    "check_for_targets_between_initiator_and_projectile_source",
    "console_cast_on_self_custom_range",
    "orb_of_storms_maximum_placement_range_%",
    "orb_of_storms_minimum_placement_range_%",
    "plunging_blade_minimum_target_distance",
    "precise_cursor_targeting_uses_contact_point_height_offset",
    "projectile_uses_contact_direction",
    "projectile_uses_contact_position",
    "projectiles_should_collide_with_flying_monsters",
    "spark_pathing_width_bounds",
  ),
  ...nameOnly(
    "what the game shows",
    "active_skill_show_cull_range",
    "damage_hit_effect_index",
    "disable_visual_hit_effect",
    "firewall_attached_projectile_effect_mtx",
    "quality_hide_display_character_panel",
  ),
  ...nameOnly("when a player can stop or continue the action", "active_skill_maintains_readied_stance_state", "channel_start_lock_cancelling_of_attack_time_%", "channel_start_lock_cancelling_scales_with_attack_speed"),
  ...nameOnly("a short time in which an enemy cannot hit the player", "active_skill_generic_grace_period_time_ms"),
  ...nameOnly("the time until a killed enemy falls apart", "slice_delay_ms"),
  ...nameOnly("reflected damage and leech", "damage_cannot_be_reflected_or_leech_if_used_by_other_object"),
  ...nameOnly("charges", "skill_can_add_multiple_charges_per_action"),
  ...nameOnly("Wind Blades and Blood Loss on the enemy. Our enemy has none", "cannot_apply_wind_blade", "skill_track_enemy_blood_loss"),
  ...nameOnly("the number of walls. Our values are for one wall", "number_of_allowed_firewalls"),

  base_is_projectile: elsewhere("PoB source", "The skill file of PoB has the flag projectile for this stat set (src/Data/Skills)."),
  is_area_damage: elsewhere("PoB source", "The skill file of PoB has the flag area for this stat set, with the comment \"is_area_damage stat\" (src/Data/Skills)."),
  skill_specific_stat_description_mode: none("game text", "It selects a text of the skill. The effect in that text has its own entry in check 4."),
  spark_min_time_between_target_clearing_ms: none("game text", "It limits how often one cast hits the same enemy. Our damage counts one hit for each use, so the limit cannot lower it."),
  wall_maximum_length: none("game text", "The length of the wall is not one of our values."),
  "wall_maximum_length_+%": notKnown("name only", "The game shows no text for this stat. The name is about the length of the wall. A name is no proof."),
  wall_is_created_in_a_circle_instead: none("game text", "The shape of the wall is not one of our values."),
  active_skill_consumes_a_lightning_infusion: off("game text", "The text of the skill says that it adds Lightning damage to the projectiles that go through the wall. It needs a Lightning Infusion."),
  infusions_have_infinite_pickup_range: none("game text", "It is about the distance to collect an Infusion."),
  consume_parried_on_hit: off("game text", "The text of the skill says that this causes an explosion. It needs a Parried enemy."),
  display_hits_X_additional_times_while_dual_wielding: off("game text", "It applies only with two weapons. A setup has one weapon."),
  "stun_threshold_+%_while_channelling": none("game text", "The Stun Threshold is not one of our values."),
  branched_blade_pillar_fissures_do_not_create_blades: none("game text", "It says which fissures create no blade. The blades have their own entry in check 4."),
  cyclone_empower_duration_ms: stance,
  cyclone_sand_coating_disk_frequency_ms: stance,
  "main_channelling_action_sustains_every_%_of_attack_time": notKnown("name only", "The game shows no text for this stat. It can be about how often the skill hits or costs Mana."),
  is_source_of_chaining_lightning_damage: notKnown("name only", "The game shows no text for this stat."),
  "active_skill_consume_wind_blade_with_magnitude_+%_final_on_hit": off("game text", "It needs Wind Blades on the enemy. Our enemy has none."),
  killing_blows_will_slice_enemies: none("game text", "The skill Dismembers the enemies that it kills. This is not one of our values."),
  skill_grant_X_frenzy_charges_against_normal_and_magic_monsters: frenzy,
  skill_grant_X_frenzy_charges_against_rare_monsters: frenzy,
  skill_grant_X_frenzy_charges_against_unique_monsters: frenzy,
  "sword_dash_%_consumed_blood_loss_to_deal_as_life_loss": bloodLoss,
  sword_dash_blood_loss_percent_of_max_life_consumed_to_apply_1_sec_life_loss: bloodLoss,
  "sword_dash_consume_%_of_blood_loss": bloodLoss,
  orb_of_storms_base_bolt_frequency_ms: orbBolts,
  orb_of_storms_base_maximum_number_of_orbs: orbBolts,
  orb_of_storms_maximum_number_of_hits: orbBolts,

  support_arcane_surge_base_duration_ms: arcaneSurge,
  "support_arcane_surge_gain_buff_on_%_of_maximum_mana_use_threshold": arcaneSurge,
  skill_rapid_fire_repeats_per_broken_seal: elsewhere("PoB source", "PoB always counts one Repeat for each Seal (src/Modules/CalcOffence.lua, DamageSeal). The stat is 1. PoB makes the cast time for the Seals 1.1 times longer. The game says that a skill takes 5% longer for each Repeat (data/keywords.json, Repeat). It is an inference that 1.1 is this 5% for the 2 Seals."),
  support_hourglass_display_cooldown_time_ms: elsewhere("support on and off", "PoB takes the Cooldown from the level data of the support."),
  support_momentum_distance_travelled_to_gain_momentum: elsewhere("support on and off", "PoB has the setting momentumDamage. It is off, and check 3 proves its effect."),
  supported_skill_triggers_living_lightning_on_dealing_lightning_damage: livingLightning,
  support_vampiric_strikes_empower_after_x_ms: missing("game text", "A Vampirically Boosted Skill deals 30% more Physical damage and leeches 30% of Physical damage as Life (data/keywords.json, VampiricBoost). PoB has no entry for it."),
  "support_%_chance_to_trigger_forward_sword_on_attack_hit": missing("game text", "The support triggers Impaling Blade. PoB does not add its damage."),
  base_number_of_additional_fissures: notKnown("game text", "The support creates a second fissure. It is not known if two fissures hit the same enemy."),
  "support_buried_blade_fountain_melee_weapon_damage_+%_final": galvanising,
  buried_blade_damage_font_radius: galvanising,
  "sharpened_blades_gain_%_of_damage_as_physical_on_slicing": honedEdge,
  sharpened_blades_duration_ms: honedEdge,
  sharpened_blades_max_stacks: honedEdge,
  "support_%_chance_trigger_flesh_chunks_on_slice": missing("game text", "The support triggers Flesh Chunks. PoB does not add their damage."),
  support_double_number_of_cooldown_uses: missing("game text", "The skill has twice as many Cooldown Uses. PoB counts only the longer Cooldown, so its uses for each second are too low."),
};

/** Check 4: the other parts of a skill or a support in the pinned data. The key is the ID of a stat set or of a granted skill. */
export const REVIEWED_PARTS: Readonly<Record<string, Review>> = {
  SparkColdInfusedPlayer: off("game text", "The skill uses this form only when it consumes a Cold Infusion."),
  FlameWallProjectileBuffPlayer: none("game text", "It adds damage to the projectiles of other skills. PoB has the setting flameWallAddedDamage for it."),
  FlameWallLingeringIgnitePlayer: notKnown("PoB source", "The pinned data has a hidden third part with Fire damage. The skill file of PoB does not have it."),
  ChannelledBloodiedBladeExplodePlayer: off("game text", "The explosion needs a Parried enemy or a Frenzy Charge."),
  ReadiedStancePlayer: none("pinned data", "This part has the stat base_deal_no_damage."),
  EarthrendReadiedPlayer: off("game text", "The skill uses this form only from Ready Stance."),
  TriggeredBladePillarPlayer: missing("game text", "Each fissure causes a blade to erupt, and the blade deals damage. PoB calculates it only as a different skill."),
  CycloneSandPlayer: stance,
  CycloneBloodPlayer: stance,
  TriggeredLivingLightningAttackPlayer: livingLightning,
  LivingLightningZapAttack: livingLightning,
  TriggeredLivingLightningSpellPlayer: livingLightning,
  LivingLightningZapSpell: livingLightning,
  TriggeredImpalingBladePlayer: missing("game text", "The support triggers this skill. PoB calculates it only as a different skill."),
  TriggeredSupportDismemberPlayer: missing("game text", "The support triggers this skill. PoB calculates it only as a different skill."),
  ShadowAssaultFinalStrikePlayer: missing("game text", "The third Strike is a separate part with its own damage."),
};

/** Check 4: the effects in the text of a skill that no stat shows. The key is the ID of the skill. A skill with no entry has no reviewed text. */
export const REVIEWED_SKILL_TEXTS: Readonly<Record<string, readonly (Review & { quote: string })[]>> = {
  SparkPlayer: [],
  FlameWallPlayer: [
    { quote: "which Ignites everything within its area", ...notKnown("PoB source", "The game text says \"Ignites as though dealing\" an amount of Fire damage. So this amount is the source of the Ignite, and not a hit. PoB does the same (fakeHit in src/Data/Skills/act_int.lua), and its average hit is 0. But PoB calculates a chance to Ignite from the amount, and the text says that the wall Ignites everything.") },
  ],
  OrbOfStormsPlayer: [],
  ChannelledBloodiedBladePlayer: [{ quote: "perform two slashing Strikes", ...missing("game text", "PoB counts one hit for each use.") }],
  EarthrendPlayer: [],
  CyclonePlayer: [{ quote: "Overlapping an Elemental Ground Surface takes on that Element", ...off("PoB source", "PoB has the setting cycloneElement. It has its first choice, None.") }],
  RendingDashPlayer: [{ quote: "Culling enemies with low enough Life", ...elsewhere("PoB source", "PoB multiplies allDps by the benefit of Culling Strike (bestCull in src/Modules/CalcOffence.lua). It is not in the other values.") }],
  ShadowAssaultPlayer: [
    { quote: "Strike rapidly three times", ...missing("game text", "PoB counts one hit for each use, with the values of the first Strikes.") },
    { quote: "creating a Shade that dashes through enemies", ...missing("game text", "PoB has no calculation for Shades.") },
    { quote: "When Ambushing, dash to the target", ...missing("game text", "PoB has no calculation for an Ambush. An Ambush expends all Darkness for more damage (data/keywords.json, Darkness), and PoB has no Darkness.") },
  ],
};

type Factor = readonly [types: readonly DamageType[], factor: number];

/** What must change in the values when the support is on (check 3). */
export interface Change {
  /** A text about "Hits": only the hit damage of these types is multiplied. Damage over time that is not from an Ailment stays the same. */
  hit?: Factor;
  /** A text about all damage: the hit damage and the damage over time of these types are multiplied. */
  damage?: Factor;
  /** Percent of all hit damage that the skill gains as this type. */
  gain?: readonly [type: DamageType, percent: number];
  /** The values are multiplied. */
  times?: readonly (readonly [value: "critChance" | "speed" | "cooldown" | "duration" | "manaCost" | "manaRegen", factor: number])[];
  /** Each length for the area is multiplied. */
  areaLength?: number;
  /** The value has this number. */
  equals?: readonly [value: "cooldown", number: number];
  /** The value becomes higher. We have no exact number. */
  higher?: "hitDps";
}

export interface LineRule extends Change {
  /** A condition with a PoB setting that is off. The change must appear when check 3 sets it. */
  setting?: readonly [name: string, value: SettingValue];
  /** The effect is not in the values. */
  review?: Review;
  /** A second effect of the same line that is not in the values. The first effect has its own check. */
  also?: Review;
}

const ALL = ["physical", "lightning", "cold", "fire", "chaos"] as const;
const ELEMENTAL = ["lightning", "cold", "fire"] as const;
const area = (percent: number): Change => ({ areaLength: Math.sqrt(1 + percent / 100) });

/** Check 3: each text line of the reviewed supports in guide/samples.ts. */
export const REVIEWED_SUPPORT_LINES: Readonly<Record<string, LineRule>> = {
  "Gain Arcane Surge after Spending a total of 40% of your Maximum Mana on Supported Skills": {
    // data/keywords.json, ArcaneSurge: 15% increased Cast Speed and 20% more Mana Regeneration Rate.
    setting: ["buffArcaneSurge", true],
    times: [["speed", 1.15], ["manaRegen", 1.2]],
  },
  "Supported Skills Gain 25% of Damage as Extra Physical Damage": { gain: ["physical", 25] },
  "Supported Skills Gain 30% of Damage as Extra Physical Damage": { gain: ["physical", 30] },
  "Supported Skills deal 50% less Elemental Damage": { damage: [ELEMENTAL, 0.5] },
  "Supported Skills Chain +1 times": { review: none("game text", "The number of enemies that one use hits is not one of our values.") },
  "Supported Skills deal 30% less Hit damage after Chaining": { setting: ["skillChainCount", 1], hit: [ALL, 0.7] },
  "Supported Skills deal 30% more Area Damage": { damage: [ALL, 1.3] },
  "Supported Skills have 50% less Area of Effect": area(-50),
  "Supported Spells deal 35% more Damage": { damage: [ALL, 1.35] },
  "Supported Spell Skills have 15% less Cast Speed": { times: [["speed", 0.85]] },
  "Supported Spells deal 30% more Hit Damage": { hit: [ALL, 1.3] },
  "Supported Skills cannot deal Critical Hits": { times: [["critChance", 0]] },
  "Supported Skills Trigger Flesh Chunks when they Dismember a target": { review: missing("game text", "PoB does not add the damage of the Flesh Chunks.") },
  "Supported Skills have 30% less Cost": { times: [["manaCost", 0.7]] },
  "Supported Skills deal 40% more Damage with Hits against Enemies that are on Low Life": { setting: ["conditionEnemyLowLife", true], hit: [ALL, 1.4] },
  "Supported Skills deal 40% less damage with Hits": { hit: [ALL, 0.6] },
  "Walls from Supported Skills are created in a Circle instead": { review: none("game text", "The shape of the wall is not one of our values.") },
  "You and Allies deal 3% more Melee damage with Melee Weapons per Supported Buried Blade within 2 metres, up to a maximum of 5 Blades": { review: galvanising },
  "Supported Skills deal 30% more Damage": { damage: [ALL, 1.3] },
  "Supported Skills have a Cooldown of 10 seconds": { equals: ["cooldown", 10] },
  "Supports Strikes you use yourself, causing a gigantic sword to periodically erupt from the earth on Hitting a target in front of you.": {
    review: missing("game text", "PoB does not add the damage of the sword."),
  },
  "Supported Skills Gain 25% of Damage as Extra Lightning Damage": { gain: ["lightning", 25] },
  "Supported Skills deal 50% less Cold and Fire Damage": { damage: [["cold", "fire"], 0.5] },
  "Supported Skill Triggers Living Lightning on dealing Lightning Damage Hits": { review: livingLightning },
  "Supported Skills have 35% increased Area of Effect": area(35),
  "After moving at least 2 metres during a single use of a Supported Skill, the rest of that use deals 40% more Damage": { setting: ["momentumDamage", true], damage: [ALL, 1.4] },
  "Supported Skills have +1 to Limit": { review: missing("game text", "A second object can deal damage. PoB counts one hit for each cast.") },
  "Supported Skills have 50% less Skill Effect Duration": { times: [["duration", 0.5]] },
  "Supported Skills have 30% more Skill Effect Duration": { times: [["duration", 1.3]] },
  "Supported Skills have 15% increased Attack Speed": { times: [["speed", 1.15]] },
  "Supported Skills have 15% increased Cast Speed": { times: [["speed", 1.15]] },
  "Supported Skills have twice as many Cooldown Uses": { review: missing("game text", "PoB counts only the longer Cooldown, so its uses for each second are too low.") },
  "Supported Skills have 50% less Cooldown Recovery Rate": { times: [["cooldown", 2]] },
  "Gain Honed Edge for 8 seconds when a Supported Skill Dismembers a target": { review: honedEdge },
  "Honed Edge grants 10% of damage Gained as Physical damage": { review: honedEdge },
  "Maximum 3 Honed Edge": { review: honedEdge },
  "Supported Skills Repeat 1 time per Seal broken": {
    higher: "hitDps",
    also: missing("game text", "A skill takes 5% longer for each Repeat (data/keywords.json, Repeat). This longer use is not in speed, usesPerSecond or manaCostPerSecond. PoB uses a factor only for the Seals."),
  },
  "Supported Skills deal 50% less Damage when Repeating": { review: elsewhere("PoB source", "PoB uses it in the damage of the Repeats (SealRepeatPenalty in src/Data/SkillStatMap.lua).") },
  "Supported Skills have a maximum of 2 Seals": { review: elsewhere("PoB source", "PoB uses it only with the setting waitForMaxSeals (src/Modules/CalcOffence.lua). The setting is off.") },
  "Supported Spells gain a Seal every 200% of cast time": { review: elsewhere("PoB source", "PoB uses it as the time for one Seal (SealGainFrequency in src/Data/SkillStatMap.lua).") },
  "Supported Skills create an additional fissure": { review: notKnown("game text", "It is not known if two fissures hit the same enemy.") },
  "Supported Skills deal 20% less Damage": { damage: [ALL, 0.8] },
  "Supported Skills have 20% less Skill Speed": { times: [["speed", 0.8]] },
  "Supported Skills are Vampirically Boosted once every 6 seconds": { review: missing("game text", "A Boosted Skill deals 30% more Physical damage and leeches 30% of Physical damage as Life (data/keywords.json, VampiricBoost). PoB has no entry for the Boost of the support.") },
};

