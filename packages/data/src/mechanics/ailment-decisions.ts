// The reviewed cases that the ailment rule in ailments.ts cannot decide. The entries are decisions by hand from the text and the stats of the skill.
// They are sorted by skill ID. The question is for the skill by itself: a part that needs a Charge, an Infusion, a stance, an ailment or a ground effect of another source does not count.
// One exception: a gas cloud of the skill explodes only with a Detonator Skill (keyword Detonator). That is a "yes" with a condition for the player.

import type { Ailment, DamageType, State } from "./ailments.js";

/** Do the hits of this skill deal this damage by themselves? A decision also applies when the rule has a result. */
export interface DamageDecision {
  skillId: string;
  name: string;
  damage: readonly DamageType[];
  decision: State;
  /** For "yes": what must also happen. null: nothing. Without it the damage does not count. */
  condition: string | null;
  reason: string;
}

/** Does this skill cause the ailment in a way that its damage does not show? The rule reads this only when no hit of the skill gives "yes". */
export interface AilmentDecision {
  skillId: string;
  name: string;
  ailments: readonly Ailment[];
  decision: State;
  /** For "yes": the limit of it. null: no limit. */
  condition: string | null;
  /** Only for "no": the text says that the hits of the skill cannot cause the ailment, and the data has no stop stat. A support cannot change this. */
  stopsOwnHits?: true;
  reason: string;
}

export const DAMAGE_DECISIONS: readonly DamageDecision[] = [
  { skillId: "Metadata/Items/Gem/SkillGemArcticCyclone", name: "Arctic Cyclone", damage: ["Cold"], decision: "yes", condition: null, reason: "Each part converts 50% of Physical damage to Cold damage and gains 20% or more of damage as Cold damage. Only the type is missing." },
  { skillId: "Metadata/Items/Gem/SkillGemArcticCyclone", name: "Arctic Cyclone", damage: ["Lightning", "Fire"], decision: "no", condition: null, reason: "This damage needs an Elemental Ground Surface of another source." },
  { skillId: "Metadata/Items/Gem/SkillGemAscendancyPoisonousConcoction", name: "Acidic Concoction", damage: ["Fire"], decision: "no", condition: null, reason: "The Fire explosion needs a target that is already Poisoned and then a Detonator Skill." },
  { skillId: "Metadata/Items/Gem/SkillGemCyclone", name: "Cyclone", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an Elemental Ground Surface of another source." },
  { skillId: "Metadata/Items/Gem/SkillGemDetonateMinion", name: "Detonate Minion", damage: ["Fire"], decision: "not known", condition: null, reason: "The data does not show if the Minion or the player deals the hit." },
  { skillId: "Metadata/Items/Gem/SkillGemDetonatingArrow", name: "Detonating Arrow", damage: ["Fire"], decision: "yes", condition: null, reason: "The arrow gains Fire damage for each stage, and the skill makes the stages when you Channel it." },
  { skillId: "Metadata/Items/Gem/SkillGemElementalSiphon", name: "Elemental Siphon", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "These types are for the Resistance that the skill removes. No text and no stat gives the hit this damage." },
  { skillId: "Metadata/Items/Gem/SkillGemFragmentationRounds", name: "Fragmentation Rounds", damage: ["Cold"], decision: "no", condition: null, reason: "The Cold explosion needs a target that is already Frozen." },
  { skillId: "Metadata/Items/Gem/SkillGemGasArrow", name: "Gas Arrow", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gem/SkillGemGasGrenade", name: "Gas Grenade", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gem/SkillGemHeartOfIce", name: "Heart of Ice", damage: ["Cold"], decision: "no", condition: null, reason: "The text says that the skill Chills as though it deals Cold damage. No text says that it deals damage or Freezes." },
  { skillId: "Metadata/Items/Gem/SkillGemOilBarrage", name: "Oil Barrage", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning part needs a Power Charge. The skill does not give one." },
  { skillId: "Metadata/Items/Gem/SkillGemOilGrenade", name: "Oil Grenade", damage: ["Fire"], decision: "no", condition: null, reason: "The grenade hits with Physical damage. The Oil Ground deals no hit, and another source must Ignite it." },
  { skillId: "Metadata/Items/Gem/SkillGemReleaseToxins", name: "Release Toxins", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gem/SkillGemTempestBell", name: "Tempest Bell", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "The shockwave gets this damage only when another skill puts an ailment on the Bell." },
  { skillId: "Metadata/Items/Gem/SkillGemTwister", name: "Twister", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an Elemental Ground Surface or an elemental Whirlwind of another source." },
  { skillId: "Metadata/Items/Gem/SkillGemUniqueDuskVigilTriggeredBlazingCluster", name: "Ember Fusillade", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning beams need a Lightning Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark", name: "Spark", damage: ["Cold"], decision: "no", condition: null, reason: "The Cold damage needs a Cold Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gem/SkillGemWhirlwindLance", name: "Whirlwind Lance", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an elemental Whirlwind. The skill alone makes a Whirlwind with no element." },
  { skillId: "Metadata/Items/Gem/SkillGemWyvernFlameBreath", name: "Flame Breath", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning damage needs a Power Charge. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemArcticTombPlayer", name: "Arctic Tomb", damage: ["Cold"], decision: "yes", condition: null, reason: "The explosion has added Cold damage for each stage, and the skill makes the stages." },
  { skillId: "Metadata/Items/Gems/SkillGemBallLightning", name: "Ball Lightning", damage: ["Fire"], decision: "no", condition: null, reason: "The Fire damage needs a Fire Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemBladePlunge", name: "Blade Plunge", damage: ["Lightning"], decision: "no", condition: null, reason: "The blades fire lightning bolts only when the Lightning beams of another skill charge them." },
  { skillId: "Metadata/Items/Gems/SkillGemBladeVortex", name: "Blade Vortex", damage: ["Lightning"], decision: "no", condition: null, reason: "Only electrified blades deal Lightning damage. The skill needs an electrified target for them." },
  { skillId: "Metadata/Items/Gems/SkillGemBlueflameBracersChargedflame", name: "Chargedflame", damage: ["Fire"], decision: "no", condition: null, reason: "The hits of the skill deal Lightning damage. The Fire type is for the Ignite that the skill needs." },
  { skillId: "Metadata/Items/Gems/SkillGemBlueflameBracersFrostflame", name: "Frostflame", damage: ["Fire"], decision: "no", condition: null, reason: "The hits of the skill deal Cold damage. The Fire type is for the Ignite that the skill needs." },
  { skillId: "Metadata/Items/Gems/SkillGemBunkerbuster", name: "Bunkerbuster", damage: ["Fire"], decision: "yes", condition: null, reason: "The explosion deals Fire damage from the Life of the Minion that the skill uses. The hit is from the skill, not from the Minion." },
  { skillId: "Metadata/Items/Gems/SkillGemComet", name: "Comet", damage: ["Fire"], decision: "no", condition: null, reason: "The Fire damage needs a Fire Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemConcussiveTrap", name: "Concussive Trap", damage: ["Fire"], decision: "no", condition: null, reason: "The Projectiles need a target that is already Ignited." },
  { skillId: "Metadata/Items/Gems/SkillGemConcussiveTrap", name: "Concussive Trap", damage: ["Cold"], decision: "no", condition: null, reason: "The icy blast needs a target that is already Frozen." },
  { skillId: "Metadata/Items/Gems/SkillGemCorpseCloud", name: "Decompose", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gems/SkillGemCorpsewadeCorpseCloud", name: "Decompose", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gems/SkillGemCulturalBannerMaraketh", name: "Maraketh Standard", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an elemental Whirlwind. The skill alone makes a Whirlwind with no element." },
  { skillId: "Metadata/Items/Gems/SkillGemEarthrend", name: "Earthrend", damage: ["Lightning"], decision: "no", condition: null, reason: "The blades fire lightning bolts only when the Lightning beams of another skill charge them." },
  { skillId: "Metadata/Items/Gems/SkillGemEmberFusillade", name: "Ember Fusillade", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning beams need a Lightning Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemEyeOfWinter", name: "Eye of Winter", damage: ["Lightning", "Fire"], decision: "no", condition: null, reason: "This damage needs an Elemental Ground Surface or an Orb of another source." },
  { skillId: "Metadata/Items/Gems/SkillGemFirestorm", name: "Firestorm", damage: ["Lightning", "Cold"], decision: "no", condition: null, reason: "The lightning bolts need a Lightning Infusion, and the ice bolts need a Cold Infusion. The skill does not give them." },
  { skillId: "Metadata/Items/Gems/SkillGemFlameWall", name: "Flame Wall", damage: ["Lightning"], decision: "no", condition: null, reason: "The wall gives this damage to the Projectiles of other skills, and only with a Lightning Infusion." },
  { skillId: "Metadata/Items/Gems/SkillGemFrostWall", name: "Frost Wall", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning explosion needs a Lightning Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemFrostflameNova", name: "Frostflame Nova", damage: ["Fire"], decision: "no", condition: null, reason: "The hits of the skill deal Cold damage. The Fire type is for the Ignite that the skill needs." },
  { skillId: "Metadata/Items/Gems/SkillGemHeraldOfAsh", name: "Herald of Ash", damage: ["Fire"], decision: "yes", condition: null, reason: "The explosion of the skill deals Fire damage from the Overkill damage and always Ignites." },
  { skillId: "Metadata/Items/Gems/SkillGemMaligarosPerfection", name: "Maligaro's Extraction", damage: ["Lightning"], decision: "no", condition: null, reason: "Only electrified blades deal Lightning damage. The skill needs an electrified target for them." },
  { skillId: "Metadata/Items/Gems/SkillGemPerfectSquall", name: "Perfect Squall", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an Elemental Ground Surface or an elemental Whirlwind of another source." },
  { skillId: "Metadata/Items/Gems/SkillGemPestilentVolley", name: "Pestilent Volley", damage: ["Fire"], decision: "no", condition: null, reason: "The Fire explosion needs a target that is already Poisoned and then a Detonator Skill." },
  { skillId: "Metadata/Items/Gems/SkillGemPoisonTrap", name: "Poison Trap", damage: ["Fire"], decision: "yes", condition: "A Detonator Skill must make the gas explode.", reason: "The gas explodes with Fire damage. The explosion does not start by itself." },
  { skillId: "Metadata/Items/Gems/SkillGemRainOfSteel", name: "Rain of Steel", damage: ["Lightning"], decision: "no", condition: null, reason: "The blades fire lightning bolts only when the Lightning beams of another skill charge them." },
  { skillId: "Metadata/Items/Gems/SkillGemRend", name: "Rend", damage: ["Lightning"], decision: "no", condition: null, reason: "The Lightning damage needs a Power Charge. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemSpark", name: "Spark", damage: ["Cold"], decision: "no", condition: null, reason: "The Cold damage needs a Cold Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemTriggeredElementalDischargeOnConsumeIgnite", name: "Elemental Discharge", damage: ["Lightning", "Cold"], decision: "no", condition: null, reason: "The skill starts when an Ignite is Consumed, and it deals only the damage type of the Consumed ailment. That is Fire." },
  { skillId: "Metadata/Items/Gems/SkillGemWeaponmasterTriggeredBladePillar", name: "Blades of the Blackguard", damage: ["Lightning"], decision: "no", condition: null, reason: "The blades fire lightning bolts only when the Lightning beams of another skill charge them." },
  { skillId: "Metadata/Items/Gems/SkillGemWhirlingSlash", name: "Whirling Slash", damage: ["Lightning", "Fire", "Cold"], decision: "no", condition: null, reason: "This damage needs an elemental Whirlwind. The skill alone makes a Whirlwind with no element." },
  { skillId: "Metadata/Items/Gems/UniqueSkillGemHeraldOfAsh", name: "Herald of Ash", damage: ["Fire"], decision: "yes", condition: null, reason: "The explosion of the skill deals Fire damage from the Overkill damage and always Ignites." },
];

export const AILMENT_DECISIONS: readonly AilmentDecision[] = [
  { skillId: "Metadata/Items/Gem/SkillGemAscendancyPoisonousConcoction", name: "Acidic Concoction", ailments: ["Poison"], decision: "no", condition: null, reason: "The gas cloud and the Necrotic Poison need a target that is already Poisoned." },
  { skillId: "Metadata/Items/Gem/SkillGemAscendancyUnboundAvatar", name: "Unbound Avatar", ailments: ["Shock", "Ignite", "Freeze", "Chill"], decision: "no", condition: null, reason: "The skill has no hit. It lets the hits of your other skills cause these ailments." },
  { skillId: "Metadata/Items/Gem/SkillGemBloodSacrifice", name: "Blood Sacrifice", ailments: ["Bleeding"], decision: "yes", condition: "Only your Attack Hits inflict it.", reason: "The Buff of the skill makes all your Attack Hits inflict Bleeding. No other source of Bleeding chance is necessary." },
  { skillId: "Metadata/Items/Gem/SkillGemFragmentationRounds", name: "Fragmentation Rounds", ailments: ["Freeze"], decision: "no", condition: null, reason: "The skill Consumes Freeze. Its own hits have a stat that stops Freeze." },
  { skillId: "Metadata/Items/Gem/SkillGemFreezingMark", name: "Freezing Mark", ailments: ["Freeze"], decision: "no", condition: null, reason: "The skill has no hit. It makes it easier for other skills to Freeze the target." },
  { skillId: "Metadata/Items/Gem/SkillGemGasArrow", name: "Gas Arrow", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gem/SkillGemGasGrenade", name: "Gas Grenade", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gem/SkillGemHeartOfIce", name: "Heart of Ice", ailments: ["Chill"], decision: "yes", condition: null, reason: "The skill Chills all enemies in your Presence as though it deals Cold damage." },
  { skillId: "Metadata/Items/Gem/SkillGemHeraldOfPlague", name: "Herald of Plague", ailments: ["Poison"], decision: "no", condition: null, reason: "The skill only spreads the Poison of another skill." },
  { skillId: "Metadata/Items/Gem/SkillGemOilGrenade", name: "Oil Grenade", ailments: ["Ignite"], decision: "no", condition: null, reason: "A Detonator Skill or Ignited Ground must Ignite the Oil. The skill alone does not." },
  { skillId: "Metadata/Items/Gem/SkillGemPinnacleOfPower", name: "Pinnacle of Power", ailments: ["Shock", "Ignite", "Freeze"], decision: "no", condition: null, reason: "The skill has no hit. It lets the Elemental Damage of your other skills cause these ailments." },
  { skillId: "Metadata/Items/Gem/SkillGemPoisonBurstArrow", name: "Poisonburst Arrow", ailments: ["Poison"], decision: "yes", condition: null, reason: "The burst Poisons each target in its area as though it hits. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gem/SkillGemPrimalStrikes", name: "Primal Strikes", ailments: ["Shock"], decision: "no", condition: null, reason: "The skill Consumes Shock. Its own hits have a stat that stops Shock." },
  { skillId: "Metadata/Items/Gem/SkillGemReleaseToxins", name: "Release Toxins", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gem/SkillGemSanguineRevelry", name: "Sanguine Revelry", ailments: ["Bleeding"], decision: "no", condition: null, reason: "The skill reacts to an enemy that is Bleeding. It does not cause Bleeding." },
  { skillId: "Metadata/Items/Gem/SkillGemSiphonElements", name: "Siphon Elements", ailments: ["Shock", "Ignite", "Freeze"], decision: "no", condition: null, reason: "The skill has no hit. It reacts when another skill causes these ailments." },
  { skillId: "Metadata/Items/Gem/SkillGemSnipe", name: "Snipe", ailments: ["Freeze"], decision: "no", condition: null, reason: "The skill Consumes Freeze. Its explosion has a stat that stops Freeze." },
  { skillId: "Metadata/Items/Gem/SkillGemSpearOfSolaris", name: "Spear of Solaris", ailments: ["Shock", "Freeze"], decision: "no", condition: null, reason: "The skill gets Glory from these ailments. Its own hits deal Fire damage." },
  { skillId: "Metadata/Items/Gem/SkillGemVineArrow", name: "Vine Arrow", ailments: ["Poison"], decision: "no", condition: null, reason: "The skill does not Poison. Another skill can Poison its plant." },
  { skillId: "Metadata/Items/Gem/SkillGemWolfArcticHowl", name: "Arctic Howl", ailments: ["Freeze"], decision: "yes", condition: "Another skill must first bring the enemy to Primed for Freeze.", reason: "The skill Freezes an enemy that is Primed for Freeze. It cannot cause Freeze Buildup itself." },
  { skillId: "Metadata/Items/Gems/SkillGemBallLightning", name: "Ball Lightning", ailments: ["Ignite"], decision: "no", condition: null, reason: "The Ignited Ground needs a Fire Infusion. The skill does not give one." },
  { skillId: "Metadata/Items/Gems/SkillGemBladePlunge", name: "Blade Plunge", ailments: ["Bleeding"], decision: "no", condition: null, reason: "The explosion inflicts Bleeding only from Blood Stance. The skill does not start this stance." },
  { skillId: "Metadata/Items/Gems/SkillGemBladeVortex", name: "Blade Vortex", ailments: ["Poison"], decision: "no", condition: null, reason: "Only blades from a Poisoned target Poison. Another skill must Poison the target first." },
  { skillId: "Metadata/Items/Gems/SkillGemBloodHunt", name: "Blood Hunt", ailments: ["Bleeding"], decision: "no", condition: null, reason: "The skill Consumes Bleeding. Its own hits cannot cause it." },
  { skillId: "Metadata/Items/Gems/SkillGemCobraLash", name: "Cobra Lash", ailments: ["Poison"], decision: "no", condition: null, stopsOwnHits: true, reason: "The skill only spreads the Poison of another skill. The text says that it cannot inflict Poison in another way." },
  { skillId: "Metadata/Items/Gems/SkillGemConcussiveTrap", name: "Concussive Trap", ailments: ["Ignite"], decision: "no", condition: null, reason: "The Ignited Ground needs a target that is already Ignited." },
  { skillId: "Metadata/Items/Gems/SkillGemCorpseCloud", name: "Decompose", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gems/SkillGemCorpsewadeCorpseCloud", name: "Decompose", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gems/SkillGemDarkTempest", name: "His Dark Horizon", ailments: ["Freeze", "Chill"], decision: "not known", condition: null, reason: "The text gives Chill and Freeze Buildup, but the game data marks the skill as unused." },
  { skillId: "Metadata/Items/Gems/SkillGemGalvanicField", name: "Galvanic Field", ailments: ["Shock"], decision: "no", condition: null, reason: "The skill reacts when another skill Shocks. Its own Orb cannot Shock." },
  { skillId: "Metadata/Items/Gems/SkillGemHaemorrhage", name: "Haemorrhage", ailments: ["Bleeding"], decision: "no", condition: null, reason: "The skill Ruptures Bleeding that is already on the target. Its own hits cannot cause it." },
  { skillId: "Metadata/Items/Gems/SkillGemHisWinnowingFlame", name: "His Winnowing Flame", ailments: ["Ignite"], decision: "no", condition: null, reason: "The skill Consumes Ignite. Its own hits have a stat that stops Ignite." },
  { skillId: "Metadata/Items/Gems/SkillGemMaligarosPerfection", name: "Maligaro's Extraction", ailments: ["Poison"], decision: "no", condition: null, reason: "Only blades from a Poisoned target Poison. Another skill must Poison the target first." },
  { skillId: "Metadata/Items/Gems/SkillGemPestilentVolley", name: "Pestilent Volley", ailments: ["Poison"], decision: "no", condition: null, reason: "The skill only spreads Poison that is already on the target." },
  { skillId: "Metadata/Items/Gems/SkillGemPoisonTrap", name: "Poison Trap", ailments: ["Poison"], decision: "yes", condition: null, reason: "The gas cloud inflicts Necrotic Poison on each enemy in it. It needs no other source of Poison." },
  { skillId: "Metadata/Items/Gems/SkillGemShockAndAwe", name: "Shock and Awe", ailments: ["Shock"], decision: "no", condition: null, reason: "The skill gets Glory when another skill Shocks. Its own bolts cannot Shock." },
  { skillId: "Metadata/Items/Gems/SkillGemSiegeOfTime", name: "Siege of Time", ailments: ["Freeze"], decision: "no", condition: null, reason: "\"Freezing time\" is not the ailment." },
  { skillId: "Metadata/Items/Gems/SkillGemWeaponmasterTriggeredBladePillar", name: "Blades of the Blackguard", ailments: ["Shock"], decision: "no", condition: null, reason: "\"Shocking brutality\" is not the ailment." },
];
