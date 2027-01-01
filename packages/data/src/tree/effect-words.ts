// Translates the effects that Path of Building reads in a game text (ModCache.json, COMMUNITY EVIDENCE) to the effects of effects.ts.
// The vocabulary is closed. A name, a condition or a flag that is not here makes the line "not read". Then the line needs a reviewed entry.
import { parseEffects, type EffectChange, type Need, type StateNeed, type SubjectId, type TreeEffect } from "./effects.js";

/** One effect of ModCache.json. The number keys "1", "2" and so on hold the conditions. */
export interface PobMod {
  name: string;
  type: string;
  value?: unknown;
  flags?: number;
  keywordFlags?: number;
  [place: string]: unknown;
}
export interface PobTag {
  type: string;
  var?: string;
  varList?: string[];
  neg?: boolean;
  actor?: string;
  threshold?: number;
  upper?: boolean;
  skillType?: number;
  skillTypeList?: number[];
  skillName?: string;
  skillNameList?: string[];
  stat?: string;
  statList?: string[];
  slotName?: string;
  itemSlot?: string;
  rarityCond?: string;
}

/** The text has a word of Path of Building that this file does not know. */
export class UnknownWord extends Error {}

/** The names of Path of Building with the same meaning for this project. "@" gives the smaller subjects that a locked node can take away. "*" at the end of a group: a lower number is better. "~": the direction does not say if it is better. */
const GROUPS: readonly (readonly [names: string, effect: string])[] = [
  // Damage
  ["Damage", "damage [damage]"],
  ["PhysicalDamage", "damage [deals:Physical]"],
  ["FireDamage", "damage [deals:Fire]"],
  ["ColdDamage", "damage [deals:Cold]"],
  ["LightningDamage MaxLightningDamage", "damage [deals:Lightning]"],
  ["ChaosDamage", "damage [deals:Chaos]"],
  ["ElementalDamage", "damage [deals:Fire|deals:Cold|deals:Lightning]"],
  ["EmpoweredIncrease", "damage [Attack] {Empowered}"],
  ["AncestralBoostDamage", "damage [Attack] {AncestrallyBoosted}"],
  ["AncestralBoostAreaOfEffect", "area [Area] {AncestrallyBoosted}"],
  ["LuckyHitsChance", "damage [Hit]"],
  ["PhysicalLuckyHitsChance", "damage [Hit] [deals:Physical]"],
  ["LightningLuckyHitsChance", "damage [Hit] [deals:Lightning]"],
  ["ProjectileSpeedAppliesToBowDamage", "damage [Projectile] [weapon attack] {UsingBow} {NamedModifier}"],
  ["CompanionDamageAppliesToPlayer", "damage [damage] {NamedModifier}"],
  ["SkillDamageIncreasedPerRedSupport", "damage [damage] {RedSupports}"],
  ["SkillSpeedIncreasedPerGreenSupport", "skill-speed [!Triggered] [!HasReservation] {GreenSupports}"],
  ["SkillCritChanceIncreasedPerBlueSupport", "crit [can crit] {BlueSupports}"],
  ["ElementalPenetration HitsInvertEleResChance IgnoreNonNegativeEleRes", "penetration [Hit] [deals:Fire|deals:Cold|deals:Lightning]"],
  ["FirePenetration", "penetration [Hit] [deals:Fire]"],
  ["ColdPenetration", "penetration [Hit] [deals:Cold]"],
  ["LightningPenetration", "penetration [Hit] [deals:Lightning]"],
  ["ChanceToIgnoreEnemyArmour", "penetration [Hit] [deals:Physical]"],
  ["LightningMin LightningMax", "added-damage [Hit]"],
  ["PhysicalMin PhysicalMax", "added-damage [Hit]"],
  ["CritChance CritMultiplier CritChanceBase InevitableCriticalHits", "crit [can crit]"],
  ["Accuracy", "accuracy [Attack]"],
  // The penalty starts at a distance of 2 metres (Path of Building, src/Modules/Data.lua, AccuracyFalloffStart).
  ["AccuracyPenalty*", "accuracy [Attack] {EnemyFar}"],
  ["EnemyAccuracyDistancePenalty", "damage-taken @evasion-value {EnemyFar}"],
  // Speed, area and the use of skills
  ["Speed", "skill-speed [!Triggered] [!HasReservation]"],
  ["ReloadSpeed InstantReloadChance ChanceToNotConsumeAmmo", "attack-speed [CrossbowSkill|CrossbowAmmoSkill]"],
  ["AreaOfEffect", "area [Area]"],
  ["Duration~", "duration [Duration]"],
  ["ProjectileSpeed ChainChance TerrainChainChance", "projectiles [Projectile]"],
  ["PierceCount", "projectiles [Projectile] >Pierced"],
  ["ProjectileCount TwoAdditionalProjectilesChance SurpassingProjectileChance", "projectiles [Projectile] [!ProjectilesNumberModifiersNotApplied]"],
  ["CooldownRecovery AdditionalCooldownUses", "cooldown [Cooldown|AffectedByCooldownRate]"],
  ["CostEfficiency RageCostBase*", "cost [!HasReservation] [!Triggered]"],
  ["LifeCost*", "cost @life-cost [!HasReservation] [!Triggered]"],
  ["ManaCost* ManaCostEfficiency", "mana-cost [!HasReservation] [!Triggered]"],
  ["HybridManaAndLifeCost_Life~ BaseManaCostAsLifeCost*", "mana-cost @life-cost [!HasReservation] [!Triggered] >SkillCostsLife"],
  ["ReservationEfficiency Reserved*", "reservation [HasReservation]"],
  ["SkillLimit", "limit [Limit]"],
  ["MeleeWeaponRangeMetre UnarmedRangeMetre", "range [Strike]"],
  ["DetonationTime~", "duration [DetonatesAfterTime|Grenade]"],
  ["GrenadeActivateTwice", "damage [Grenade]"],
  // Ailments and control
  ["AilmentMagnitude", "ailment [ailment]"],
  ["AilmentChance", "ailment @shock-chance [ailment]"],
  ["EnemyAilmentDuration", "ailment [ailment]"],
  ["EnemyElementalAilmentDuration", "ailment [causes:Shock|causes:Ignite|causes:Freeze|causes:Chill]; electrocute [Hit] [deals:Lightning] {enemy:Electrocuted}"],
  ["EnemyShockChance", "shock @shock-chance [causes:Shock]"],
  ["EnemyShockMagnitude EnemyShockDuration ShockCanStack ShockStacksMax", "shock [causes:Shock]"],
  ["EnemyIgniteChance EnemyIgniteDuration", "ignite [causes:Ignite]"],
  ["EnemyBleedDuration", "bleeding [causes:Bleeding]"],
  ["EnemyPoisonDuration", "poison [causes:Poison]"],
  ["PoisonCanStack PoisonStacks", "poison @poison-stacks [causes:Poison]"],
  ["IgniteFaster", "ignite @damage-over-time [causes:Ignite]"],
  ["BleedFaster", "bleeding @damage-over-time [causes:Bleeding]"],
  ["PoisonFaster", "poison @damage-over-time [causes:Poison]"],
  ["PoisonChance", "poison [Hit] [deals:Physical|deals:Chaos] >enemy:Poisoned"],
  ["EnemyChillMagnitude EnemyChillDuration ChillCanStack ChillStacksMax ChillMax", "chill [causes:Chill]"],
  ["EnemyFreezeBuildup EnemyFreezeDuration", "freeze [causes:Freeze]"],
  ["EnemyElectrocuteBuildup", "electrocute [Hit] {enemy:Electrocuted}"],
  ["ShockBase", "shock [causes:Shock]"],
  ["ChillBase", "chill [causes:Freeze]"],
  ["ColdCanIgnite", "ignite [Hit] [deals:Cold] >enemy:Ignited"],
  ["ChaosCanIgnite", "ignite [Hit] [deals:Chaos] >enemy:Ignited"],
  ["ChaosCanShock", "shock [Hit] [deals:Chaos] >enemy:Shocked"],
  ["PhysicalCanShock", "shock [Hit] [deals:Physical] >enemy:Shocked"],
  ["FireCanShock", "shock [Hit] [deals:Fire] >enemy:Shocked"],
  ["ColdCanShock", "shock [Hit] [deals:Cold] >enemy:Shocked"],
  ["ChaosCanFreeze", "freeze [Hit] [deals:Chaos] >enemy:Frozen"],
  ["CanChill", "chill [Hit] >enemy:Chilled"],
  ["LightningCanElectrocution", "electrocute [Hit] [deals:Lightning] >enemy:Electrocuted"],
  // These three are about the Magnitude of Bleeding.
  ["FireCanBleed", "bleeding @damage-over-time [Hit] [deals:Fire] [causes:Bleeding]"],
  ["ColdCanBleed", "bleeding @damage-over-time [Hit] [deals:Cold] [causes:Bleeding]"],
  ["LightningCanBleed", "bleeding @damage-over-time [Hit] [deals:Lightning] [causes:Bleeding]"],
  ["DecayInflicted", "damage-over-time [AppliesDecay]"],
  ["EnemyHeavyStunBuildup", "stun [Hit]"],
  ["EnemyImmobilisationBuildup", "immobilise [Hit]"],
  ["EnemyPinBuildup", "pin [Hit] {enemy:Pinned}"],
  ["CanPin", "pin [Hit] >enemy:Pinned"],
  ["EnemyKnockbackDistance", "knockback [Hit] {Knockback}"],
  ["EnemyKnockbackChance", "knockback [Hit] >Knockback"],
  ["ArmourBreakPerHit FullyBrokenArmourEffect ArmourBreakFireDamageTaken FullyBrokenArmourIncreasesAllDamageFromHits Condition:CanArmourBreakBelowZero", "armour-break [Hit] {BreakArmour}"],
  ["Condition:CanArmourBreak", "armour-break [Hit] >BreakArmour >enemy:ArmourFullyBroken"],
  ["CullPercent", "culling [Hit] {CullingStrike}"],
  ["CanCull", "culling [Hit] >CullingStrike"],
  ["ExplodeMod", "explode [damage] {Kill}"],
  ["FireExposureEffect ColdExposureEffect LightningExposureEffect ExtraExposure", "exposure [deals:Fire|deals:Cold|deals:Lightning] {enemy:HasExposure}"],
  ["WitherEffect", "withered {enemy:Withered}"],
  ["Condition:CanWither", "withered >enemy:Withered"],
  ["ImpaleEffect", "impale [Hit] {enemy:Impaled}"],
  ["DebilitateChance", "enemies"],
  ["ApplyCriticalWeakness", "crit [can crit]"],
  ["EnemyJaggedGroundMagnitude", "slow {JaggedGround}"],
  ["IceCrystalLife~", "other [IceCrystal]"],
  ["CannotBeEvaded", "accuracy [Attack]"],
  ["LifeLeechAmount LifeLeechRate~ CanLeechLifeOnFullLife", "leech @life-leech {LeechingLife}"],
  ["ManaLeechAmount ManaLeechRate~", "leech @mana {LeechingMana}"],
  ["EnergyShieldLeechAmount", "leech {LeechingEnergyShield}"],
  ["LifeLeechBasedOnFireDamage", "leech @life-leech [deals:Fire] {LeechingLife}"],
  ["LifeLeechBasedOnElementalDamage", "leech @life-leech [deals:Fire|deals:Cold|deals:Lightning] {LeechingLife}"],
  ["LifeLeechBasedOnChaosDamage", "leech @life-leech [deals:Chaos] {LeechingLife}"],
  ["ManaLeechBasedOnChaosDamage", "leech @mana [deals:Chaos] {LeechingMana}"],
  ["EnergyShieldLeechBasedOnChaosDamage", "leech [deals:Chaos] {LeechingEnergyShield}"],
  ["DamageLifeLeech", "leech @life-leech [damage] >LeechingLife"],
  // Kinds of skills
  ["CurseEffect CurseActivation EnemyCurseLimit", "curse [AppliesCurse]"],
  ["WarcrySpeed WarcryPower MinimumWarcryPower ExtraEmpoweredAttacks", "warcry [Warcry]"],
  ["MinionRevivalSpeed ActiveMinionLimit", "minions [CreatesMinion]"],
  ["StrengthAddedToCompanions", "companions [CreatesCompanion]"],
  ["TakenFromCompanionBeforeYou", "damage-taken [CreatesCompanion]"],
  ["ActiveTrapLimit", "traps [ThrowsTrap]"],
  ["AuraEffect Magnitude", "aura [Aura|Banner|AffectsPresence|Buff]"],
  ["BuffEffect LocalEffect", "buff [Buff|Mark|Offering|Aura]"],
  ["UnwillingOffering", "offering [Offering]"],
  ["EnergyGenerated MaximumEnergy EnergyRefundChance EnergyConsumeHalfChance", "meta [GeneratesEnergy] [Meta]"],
  ["AftershockChance", "aftershock [Slam]"],
  ["AncestralEmpowerment Condition:AncestrallyBoosted", "damage [Slam] [!Triggered] [!CannotSpiritStrike] >AncestrallyBoosted"],
  ["Multiplier:ConsumedFrenzyChargeEffect", "charges [SkillConsumesFrenzyChargesOnUse]"],
  ["Multiplier:ExtraConsumablePowerCharges", "charges [SkillConsumesPowerChargesOnUse]"],
  ["Multiplier:DemonFlameMaximum", "other {DemonForm}"],
  ["BreachFlameOnlyPurple BreachFlameOnlyBlue BreachFlameOnlyRed Unravelling Condition:CeremonialAblution", "other"],
  ["Condition:StrategicEmbankments", "totems {HaveTotem}"],
  ["UmbralWell", "other [CreatesSkeletonMinion]"],
  ["GainMainHandDmgFromParent Multiplier:MainHandDamageToAllies", "allies {HaveAlly} {UsingWeapon}"],
  ["Multiplier:UnholyMightMagnitude", "allies {UnholyMight}"],
  ["Condition:UnholyMight", "damage [damage] >UnholyMight"],
  // Charges and Rage
  ["PowerChargesMax PowerChargesDuration", "charges {PowerCharge}"],
  ["FrenzyChargesMax FrenzyChargesDuration", "charges {FrenzyCharge}"],
  ["EnduranceChargesMax EnduranceChargesDuration", "charges {EnduranceCharge}"],
  ["Condition:CanGainRage", "rage >HaveRage"],
  ["MaximumRage", "rage {HaveRage}"],
  ["InherentRageLoss* InherentRageLossDelay InherentRageLossIsPrevented", "rage @rage-loss {HaveRage}"],
  ["RageEffect", "rage @rage-effect {HaveRage}"],
  ["ManaRegenAppliesToRageRegen", "rage {HaveRage} {NamedModifier} also(mana-regeneration)"],
  ["RageRegenPercent", "rage >HaveRage"],
  // Totems
  ["TotemLife", "totems {HaveTotem}; totems [applies:Totem Life]"],
  ["TotemPlacementSpeed TotemDuration TotemElementalResist TotemElementalResistMax ActiveTotemLimit", "totems {HaveTotem}"],
  ["ActiveBallistaLimit", "totems [TotemsAreBallistae]"],
  ["TakenFromTotemsBeforeYou", "damage-taken {HaveTotem}"],
  // Life and Mana
  ["Life", "life @maximum-life"],
  ["LifeRegen LifeRegenPercent", "life @life-recovery @life-regeneration"],
  ["LifeRecoveryRate", "life @life-recovery-rate"],
  ["LifeOnKill LifeOnBlock LifeOnHit", "life @life-recovery"],
  ["ManaRegen", "mana @mana-regeneration"],
  ["Mana ManaRecoveryRate ManaOnKill ManaOnBlock", "mana"],
  ["ManaDegenPercent*", "mana"],
  ["Condition:NoInherentManaRegen", "mana harm unsure(mana-regeneration)"],
  ["LifeConvertToEnergyShield", "energy-shield @life-conversion"],
  ["ExtraLifeReserved*", "life"],
  ["Spirit", "spirit"],
  ["CannotGainSpiritFromEquipment", "spirit harm"],
  ["LifeRecoup PhysicalLifeRecoup FireLifeRecoup ColdLifeRecoup LightningLifeRecoup", "recoup @life-recovery >HaveRecoup"],
  ["EnergyShieldRecoup FireEnergyShieldRecoup ColdEnergyShieldRecoup LightningEnergyShieldRecoup", "recoup @energy-shield-recovery >HaveRecoup"],
  ["ManaRecoup", "recoup @mana >HaveRecoup"],
  ["LifeLossPrevented", "damage-taken"],
  ["DamageTakenFromManaBeforeLife FireDamageTakenFromManaBeforeLife ColdDamageTakenFromManaBeforeLife LightningDamageTakenFromManaBeforeLife", "damage-taken @mana @damage-from-mana"],
  ["EternalLife", "life {HaveEnergyShield}"],
  ["ArcaneSurgeEffect", "arcane-surge {AffectedByArcaneSurge}"],
  ["ArcaneSurgeLifeRegen", "arcane-surge @life-recovery @life-regeneration {AffectedByArcaneSurge}"],
  ["Condition:ArcaneSurge", "arcane-surge @arcane-surge-gain >AffectedByArcaneSurge"],
  // Attributes, resistances and damage taken
  ["Str Dex Int All StrDex StrInt DexInt DoubledInherentAttributeBonuses", "attributes"],
  ["GlobalAttributeRequirements* GemAttributeRequirementsSatisfiedByHighestAttribute", "equipment"],
  ["GlobalWeaponAttributeRequirements*", "equipment {UsingMartialWeapon}"],
  ["FireResist ColdResist LightningResist ElementalResist FireResistMax ColdResistMax LightningResistMax ElementalResistMax FireMaxResConvertToCold FireMaxResConvertToLightning FireResConvertToCold FireResConvertToLightning", "resistances"],
  ["ChaosResist ChaosResistMax Multiplier:ChaosResistDoubled", "resistances @chaos-damage-taken"],
  ["DamageTaken* ElementalDamageTaken* PhysicalDamageReduction PhysicalDamageFromHitsTakenAsFire PhysicalDamageFromHitsTakenAsCold PhysicalDamageFromHitsTakenAsLightning PhysicalDamageTakenAsFire PhysicalDamageTakenAsCold PhysicalDamageTakenAsLightning PhysicalDamageTakenAsChaos LightningDamageTakenAsFire ColdDamageTakenAsFire ReduceCritExtraDamage EnemyUnluckyCrit", "damage-taken"],
  ["PhysicalDamageReductionMax", "damage-taken harm"],
  ["SelfBleedEffect* BleedImmune", "protection @bleeding-on-you"],
  ["SelfPoisonEffect* PoisonImmune", "protection @poison-on-you"],
  ["SelfChillEffect*", "protection @chill-on-you"],
  ["SlowEffectOnSelf* UnaffectedBySlows HinderImmune", "protection @slows-on-you"],
  ["MaimImmune", "protection @maim-on-you"],
  ["BlindImmune Condition:CannotBeBlinded", "protection @blind-on-you"],
  ["CorruptedBloodImmune", "protection @corrupted-blood-on-you"],
  ["SelfIgniteEffect* SelfIgniteDuration*", "protection @ignite-on-you"],
  ["SelfShockEffect* SelfShockDuration*", "protection @shock-on-you"],
  ["CurseEffectOnSelf* SelfFreezeEffect* SelfAilmentDuration* SelfFreezeDuration* WitherEffectOnSelf* SelfDebuffExpirationRate StunImmune ExposureImmune", "protection"],
  ["StunThreshold StunRecovery AvoidStun", "threshold @stun-on-you"],
  ["AilmentThreshold FreezeThreshold IndomitableWill", "threshold"],
  ["StunThresholdFromEnergyShield", "threshold @stun-on-you @energy-shield-threshold"],
  ["StunThresholdBasedOnEnergyShieldInsteadOfLife StunThresholdEnergyShieldPercent", "threshold @stun-on-you @energy-shield-value"],
  ["AilmentThresholdFromEnergyShield", "threshold @energy-shield-threshold"],
  // Defences
  ["Armour ArmourAppliesToFireDamageTaken ArmourAppliesToColdDamageTaken ArmourAppliesToLightningDamageTaken ArmourAppliesToElementalDamageTaken ArmourDefense", "armour"],
  ["ArmourAppliesToChaosDamageTaken", "armour @chaos-damage-taken"],
  ["EvasionGainAsArmour", "armour @evasion-value"],
  ["EvasionConvertToArmour IronReflexes", "armour; evasion harm"],
  ["Evasion", "evasion"],
  ["EvasionAppliesToFireDamageTaken EvasionAppliesToColdDamageTaken EvasionAppliesToLightningDamageTaken EvasionAppliesToPhysicalDamageTaken", "evasion @evasion-value"],
  ["EvadeChanceMax", "evasion harm"],
  ["ArmourAndEvasion", "armour; evasion"],
  ["EnergyShield", "energy-shield"],
  ["EnergyShieldAppliesToPhysicalDamageTaken", "energy-shield @energy-shield-value"],
  ["EnergyShieldOnBlock", "energy-shield @energy-shield-recovery"],
  ["EnergyShieldRechargeFaster EnergyShieldRecharge", "energy-shield-recharge"],
  ["PhysicalEnergyShieldBypass* FireEnergyShieldBypass* ColdEnergyShieldBypass* LightningEnergyShieldBypass* ChaosEnergyShieldBypass*", "energy-shield @energy-shield-value"],
  ["BlockChanceMax", "block @maximum-block {HasBlock}"],
  ["BlockChance BlockRecovery ReplaceShieldBlock", "block {HasBlock}"],
  ["BlockEffect*", "block {HasBlock}"],
  ["EvasionGainAsDeflection", "deflection @evasion-value >HaveDeflection"],
  ["ArmourGainAsDeflection", "deflection >HaveDeflection"],
  ["DeflectionRating DeflectEffect", "deflection {HaveDeflection}"],
  ["Ward", "guard {RunicWard}"],
  ["GuardFromLifeFlaskRecovery", "guard @life-flasks {UsedFlask}"],
  ["GuardFromManaFlaskRecovery", "guard @mana-flasks {UsedFlask}"],
  // Movement, flasks and items
  ["MovementSpeed DodgeRollDistance Condition:CanHaveTailwind Condition:IgnoreMovementPenalties", "movement"],
  ["MovementSpeedPenalty*", "movement"],
  ["Condition:Onslaught", "onslaught >Onslaught"],
  ["FlaskLifeRecovery FlaskLifeRecoveryRate", "flasks @life-recovery @life-flasks @life-flask-recovery"],
  ["LifeFlaskChargesGained LifeFlaskChargesGenerated", "flasks @life-flasks"],
  ["FlaskDuration~ FlaskChargesGained FlaskChanceNotConsumeCharges FlaskChargesUsed*", "flasks"],
  ["FlaskManaRecovery", "flasks @mana @mana-flask-recovery"],
  ["ManaFlaskChargesGained ManaFlaskChargesGenerated ManaFlaskChargesUsed*", "mana-flasks"],
  ["CharmChargesGained CharmDuration CharmEffect CharmLimit CharmChargesGenerated CharmChargesUsed*", "charms"],
  ["EffectOfBonusesFromQuiver", "equipment {UsingQuiver}"],
  ["EffectOfBonusesFromFocus", "equipment {UsingFocus}"],
  ["EffectOfBonusesFromRing_1 EffectOfBonusesFromRing_2 EffectOfBonusesFromRing_3 EffectOfBonusesFromAmulet AdditionalRingSlot CanUseBonded", "equipment"],
  ["InstrumentsOfPower", "weapon-pair {UsingStaff}"],
  ["NonUniqueTimeLostJewelRadius", "equipment"],
  ["LightRadius", "other"],
  ["PresenceArea", "presence"],
  ["SurroundedArea", "other >Surrounded"],
  ["SelfAurasCannotAffectAllies~", "aura [Aura]"],
  ["ParryDebuffMagnitude ParryDebuffDuration ParryRangeNonProj ParryRangeProj", "parry {Parry}"],
  ["RemnantEffect", "remnants {Remnant}"],
  // Points and skills
  ["ExtraPoints PassivePointsToWeaponSetPoints AlternateClassStart AllocateFromNodeRadius SmallPassiveSkillEffect", "points"],
  ["ExtraSkill Condition:SorceryWard", "new-skill"],
];

interface Word {
  effects: readonly TreeEffect[];
  /** 1: more is better. -1: less is better. 0: the number does not say it. */
  better: 1 | -1 | 0;
}
const WORDS: ReadonlyMap<string, Word> = new Map(GROUPS.flatMap(([names, effect]) => names.split(" ").map((entry): [string, Word] => {
  const mark = entry.at(-1);
  return [entry.replace(/[*~]$/, "").replace("_1", " 1").replace("_2", " 2").replace("_3", " 3"), { effects: parseEffects(effect), better: mark === "*" ? -1 : mark === "~" ? 0 : 1 }];
})));

/** The names that change the amount of a value that a node can convert in full. The type of the effect tells if it is a base value or a percentage. */
const AMOUNTS: ReadonlySet<string> = new Set(["Evasion", "ArmourAndEvasion", "EnergyShield", "ManaCost", "ManaCostEfficiency"]);
const AMOUNT_TYPES: Readonly<Record<string, "base" | "percent">> = { BASE: "base", INC: "percent", MORE: "percent" };

/** Inside "Minions have ..." and "Your totems have ...": only the direction of the number is important. */
const MINION_WORDS: ReadonlySet<string> = new Set(["PhysicalDamageAsChaos", "Gigantic", "Condition:CanWither"]);
/** What the enemy has. The value is the direction that is good for the player. */
const ENEMY_WORDS: Readonly<Record<string, readonly [effect: string, better: 1 | -1]>> = {
  BlindEffect: ["blind {enemy:Blinded}", 1],
  CritMultiplier: ["damage-taken @crits-on-you", -1],
  CritChance: ["damage-taken @crits-on-you", -1],
  NeverCrit: ["damage-taken @crits-on-you", 1],
  "Condition:NeverCrit": ["damage-taken @crits-on-you", 1],
  Accuracy: ["damage-taken", -1],
  ActionSpeed: ["slow", -1],
  "Condition:Hindered": ["slow >enemy:Hindered", 1],
  LifeRegen: ["enemies", -1],
  LifeReservationPercent: ["enemies", 1],
  NoEnergyShieldRecharge: ["enemies", 1],
  DamageTaken: ["damage [damage]", 1],
  ColdDamageTaken: ["damage [deals:Cold]", 1],
  ChaosResist: ["damage [deals:Chaos]", -1],
  ColdResist: ["damage [deals:Cold]", -1],
  FireResist: ["damage [deals:Fire]", -1],
  FireExposure: ["exposure [deals:Fire] >enemy:HasExposure", 1],
  ColdExposure: ["exposure [deals:Cold] >enemy:HasExposure", 1],
  LightningExposure: ["exposure [deals:Lightning] >enemy:HasExposure", 1],
};

/** The numbers of "SkillType" in src/Data/Global.lua of Path of Building, with the type name of the game data. */
const SKILL_TYPES: Readonly<Record<number, string>> = {
  1: "Attack", 2: "Spell", 5: "Buff", 6: "Minion", 8: "Area", 10: "ShieldSkill", 20: "Melee", 28: "Fire", 29: "Cold", 30: "Lightning", 32: "TriggersOtherSkill", 37: "Triggered", 39: "Aura", 48: "Channel",
  52: "Herald", 63: "Warcry", 69: "AppliesCurse", 77: "CreatesMinion", 89: "Banner", 93: "Slam", 99: "Mark", 101: "Orb", 114: "TotemsAreBallistae", 116: "CrossbowSkill|CrossbowAmmoSkill", 122: "Meta", 140: "Persistent",
  153: "ComboStacking", 155: "Offering", 157: "Shapeshift", 158: "Invocation", 159: "Grenade", 164: "CreatesFissure", 166: "NonWeaponAttack", 203: "Hazard", 219: "CreatesCompanion", 241: "Detonator", 251: "Plant", 262: "ActiveBlock",
};

/** The bits of "ModFlag" in Global.lua. All flags of an effect must fit. */
const FLAGS: readonly (readonly [bit: number, effect: string])[] = [
  [0x1, "[Attack]"], [0x2, "[Spell]"], [0x4, "[Hit]"], [0x8, "[DamageOverTime]"], [0x10, "[Spell]"], [0x100, "[Melee]"], [0x200, "[Area]"], [0x400, "[Projectile]"],
  [0x800, "[ailment]"], [0x1000, "[Melee] [Hit]"], [0x2000, "[weapon attack]"], [0x10000, "[weapon attack] {UsingAxe}"], [0x20000, "[weapon attack] {UsingBow}"], [0x40000, "[weapon attack] {UsingClaw}"],
  [0x80000, "[weapon attack] {UsingDagger}"], [0x100000, "[weapon attack] {UsingMace}"], [0x400000, "[weapon attack] {UsingSword}"], [0x800000, "[weapon attack] {UsingWand}"], [0x1000000, "[Attack] {Unarmed}"],
  [0x4000000, "[weapon attack] {UsingCrossbow}"], [0x8000000, "[weapon attack] {UsingFlail}"], [0x10000000, "[weapon attack] {UsingSpear}"], [0x20000000, "[weapon attack] {UsingQuarterstaff}"],
  [0x40000000, "[weapon attack] {UsingTalisman}"], [2 ** 32, "[weapon attack] {UsingMeleeWeapon}"], [2 ** 34, "[weapon attack] {UsingOneHandedWeapon}"], [2 ** 35, "[weapon attack] {UsingTwoHandedWeapon}"],
];
const THORNS = 0x20;

/** The bits of "KeywordFlag" in Global.lua. One of them must fit. */
const KEYWORDS: readonly (readonly [bit: number, fact: string])[] = [
  [0x1, "Aura"], [0x2, "AppliesCurse"], [0x4, "Warcry"], [0x8, "Movement"], [0x10, "Physical"], [0x20, "Fire"], [0x40, "Cold"], [0x80, "Lightning"], [0x100, "Chaos"], [0x1000, "ThrowsTrap|TriggeredByTrap"], [0x4000, "SummonsTotem|UsedByTotem"],
  [0x8000, "CreatesMinion|CommandsMinions"], [0x10000, "Attack"], [0x20000, "Spell"], [0x40000, "Hit"], [0x80000, "ailment"], [0x200000, "causes:Poison"], [0x400000, "causes:Bleeding"], [0x800000, "causes:Ignite"],
];
const ARROW = 0x800;

/** Conditions of Path of Building that are a fact of the skill, not a state. */
const FACT_CONDITIONS: Readonly<Record<string, string>> = { CommandableSkill: "CommandsMinions", BallistaSkill: "TotemsAreBallistae" };
/** Internal settings of Path of Building. They are not a condition in the game text. */
export const NOT_A_CONDITION: ReadonlySet<string> = new Set(["ArmourMax", "ArmourAvg", "AverageResourceGain", "MaxResourceGain", "MainHandAttack", "OffHandAttack", "ChaosResistDoubled", "UnwillingOfferingPower"]);
/** Names that mean the same state. */
const SAME_STATE: Readonly<Record<string, string>> = {
  RageEffect: "HaveRage", RemovableFrenzyCharge: "ConsumedFrenzyCharge", RemovablePowerCharge: "ConsumedPowerCharge", RemovableEnduranceCharge: "ConsumedEnduranceCharge",
  EnemyKilledRecently: "KilledRecently", MinionPresenceCount: "HaveMinion", NearbyAlly: "HaveAlly", PoisonAppliedRecently: "enemy:Poisoned", WarcryUsedRecently: "WarcriedRecently", BlockedPast10Sec: "BlockedRecently",
  NearbyRareOrUniqueEnemies: "RareOrUniqueEnemyNear", AtMostOneNearbyRareOrUniqueEnemy: "RareOrUniqueEnemyNear", "enemy:NearbyRareOrUniqueEnemy": "RareOrUniqueEnemyNear", NearbyEnemies: "EnemyClose", "enemy:EnemyInPresence": "EnemyInPresence",
  RedSupportGems: "RedSupports", GreenSupportGems: "GreenSupports", BlueSupportGems: "BlueSupports", BuriedBladesInPresence: "BuriedBlade", ComboStacks: "Combo", EnemyHasOpenWeakness: "enemy:OpenWeakness", ArmourFullyBroken: "enemy:ArmourFullyBroken",
  OpenWeaknessEnemyPresence: "enemy:OpenWeakness", UsingFlask: "UsedFlask", UsingLifeFlask: "UsedLifeFlask", UsingManaFlask: "UsedManaFlask", UsedManaFlaskInPast8Sec: "UsedManaFlask", CritInPast8Sec: "CritRecently", CurseExpired: "enemy:Cursed", "enemy:CurseExpired": "enemy:Cursed", StealthBrokenRecently: "InStealth",
  ConsumedCorpseRecently: "ConsumedCorpse", NonIdolAugmentsInEquipment: "AugmentsInEquipment", AlwaysHeavyStunning: "HeavyStunHit", "enemy:ExitedPresenceRecently": "EnemyInPresence",
};
/** Path of Building does not have Electrocute in its list for "affected by Ailments". The keyword ElementalAilments of the game has it: "Ignite, Chill, Freeze, Shock, and Electrocute". */
const withElectrocute = (names: readonly string[]): readonly string[] => (["Ignited", "Chilled", "Frozen", "Shocked"].every((name) => names.includes(name)) && !names.includes("Electrocuted") ? [...names, "Electrocuted"] : names);
/** In "Enemies you Curse have ..." the condition is about the enemy. */
const OF_THE_ENEMY: ReadonlySet<string> = new Set(["Cursed", "Electrocuted", "Marked", "Blinded", "Frozen", "Ignited"]);

/** The state of states.ts for a condition name of Path of Building. */
export function stateOfCondition(name: string, enemy: boolean): string {
  const full = enemy ? `enemy:${name}` : name;
  return SAME_STATE[full] ?? SAME_STATE[name] ?? full;
}

interface Conditions {
  needs: Need[];
  states: StateNeed[];
  about?: readonly SubjectId[];
}
const conditionsOf = (text: string): Conditions => {
  const [effect] = parseEffects(`other ${text}`);
  return { needs: [...effect!.needs], states: [...effect!.states] };
};
const factNeed = (facts: string, not = false): Need => ({ any: facts.split("|"), ...(not ? { not: true } : {}) });

/** A value that comes from one of these numbers is also about this subject. */
const VALUE_STATS: Readonly<Record<string, SubjectId>> = { Mana: "mana", Life: "maximum-life", Evasion: "evasion-value", EnergyShield: "energy-shield-value" };
const DAMAGE_STAT = /^(?:LifeCost|LifePerSecondCost)$/;
const ITEM_STAT = /^(Armour|Evasion|EnergyShield|LowestOfArmourAndEvasion|StrRequirements|Accuracy)On(.+)$/;

/** What one condition of Path of Building needs. An unknown one is an error. */
function readTag(tag: PobTag, ofEnemy: boolean): Conditions {
  const none: Conditions = { needs: [], states: [] };
  const statesOf = (names: readonly string[], enemy: boolean, not = false): Conditions => {
    const facts = names.flatMap((name) => FACT_CONDITIONS[name] ?? []);
    if (facts.length > 0) return { needs: [{ any: facts, ...(not ? { not: true } : {}) }], states: [] };
    const states = names.filter((name) => !NOT_A_CONDITION.has(name)).map((name) => stateOfCondition(name, enemy || (ofEnemy && OF_THE_ENEMY.has(name))));
    return states.length === 0 ? none : { needs: [], states: [{ any: [...new Set(states)], ...(not ? { not: true } : {}) }] };
  };
  switch (tag.type) {
    case "Condition":
      return statesOf(tag.varList ?? [tag.var!], false, tag.neg === true);
    case "ActorCondition":
      if (tag.actor !== "enemy") break;
      return statesOf(withElectrocute(tag.varList ?? [tag.var!]), true, tag.neg === true);
    case "Multiplier":
    case "MultiplierThreshold":
      if (tag.var === "enemyDistance") return { needs: [], states: [{ any: [tag.upper === true ? "EnemyClose" : "EnemyFar"] }] };
      return { ...statesOf([tag.var!], false), ...(tag.var === "RageEffect" ? { about: ["rage-bonus" as const] } : {}) };
    case "SkillType": {
      const names = (tag.skillTypeList ?? [tag.skillType!]).map((number) => SKILL_TYPES[number]);
      if (names.includes(undefined)) break;
      return { needs: [factNeed(names.join("|"), tag.neg === true)], states: [] };
    }
    case "SkillName":
      if (tag.skillName === "Parry") return { needs: [], states: [{ any: ["Parry"] }] };
      if (tag.skillNameList?.every((name) => name.endsWith(" Offering")) === true) return { needs: [factNeed("Offering")], states: [] };
      break;
    case "BaseFlag":
      return { needs: [factNeed("Duration")], states: [] };
    case "SlotName":
      if ((tag as { slotNameList?: unknown }).slotNameList !== undefined || tag.slotName === "Helmet" || tag.slotName === "Body Armour") return none;
      if (tag.slotName === "Weapon 2") return { needs: [], states: [{ any: ["UsingShield", "UsingFocus"] }] };
      break;
    case "ItemCondition":
      if (tag.itemSlot === "Body Armour" && tag.rarityCond === "NORMAL") return { needs: [], states: [{ any: ["NormalBodyArmour"] }] };
      break;
    case "PerStat":
    case "PercentStat":
    case "StatThreshold": {
      const stats = tag.statList ?? [tag.stat!];
      if (stats.every((stat) => DAMAGE_STAT.test(stat))) return { needs: [], states: [{ any: ["SkillCostsLife"] }] };
      if (stats.includes("BlockChance")) return { needs: [], states: [{ any: ["HasBlock"] }] };
      if (stats.includes("TotemsSummoned")) return { needs: [], states: [{ any: ["HaveTotem"] }] };
      if (stats.includes("PiercedCount")) return { needs: [factNeed("Projectile")], states: [{ any: ["Pierced"] }] };
      if (stats.includes("EmptyCharms")) return { needs: [], states: [{ any: ["EmptyCharmSlot"] }] };
      const items = stats.map((stat) => ITEM_STAT.exec(stat));
      if (items.some((item) => item !== null)) {
        const [, defence, slot] = items.find((item) => item !== null)!;
        if (defence === "Accuracy") return { needs: [], states: [{ any: ["UsingWeapon"] }] };
        if (slot === "Weapon 2") return { needs: [], states: [{ any: ["UsingShield"] }] };
        if (defence === "StrRequirements" || defence === "LowestOfArmourAndEvasion") return none;
        return { needs: [], states: [{ any: [`Item${defence}`] }] };
      }
      return { ...none, about: stats.flatMap((stat) => VALUE_STATS[stat] ?? []) };
    }
    case "Global":
    case "GlobalEffect":
    case "DistanceRamp":
    case "SkillId":
      return none;
  }
  throw new UnknownWord(`the condition ${JSON.stringify(tag)}`);
}

function readFlags(mod: PobMod): Conditions & { thorns: boolean; keywords: readonly string[] } {
  let rest = mod.flags ?? 0;
  const out: Conditions = { needs: [], states: [] };
  const add = (more: Conditions): void => {
    for (const need of more.needs) if (!out.needs.some(({ any, not }) => any.join() === need.any.join() && not === need.not)) out.needs.push(need);
    out.states.push(...more.states);
  };
  const bit = (value: number, mask: number): boolean => Math.floor(value / mask) % 2 === 1;
  const thorns = bit(rest, THORNS);
  if (thorns) rest -= THORNS;
  for (const [mask, text] of FLAGS) {
    if (!bit(rest, mask)) continue;
    rest -= mask;
    add(conditionsOf(text));
  }
  if (rest !== 0) throw new UnknownWord(`the flag ${rest}`);
  let words = mod.keywordFlags ?? 0;
  if (words === ARROW) {
    add(conditionsOf("[weapon attack] [Projectile] {UsingBow}"));
    words = 0;
  }
  const keywords: string[] = [];
  for (const [mask, fact] of KEYWORDS) {
    if (!bit(words, mask)) continue;
    words -= mask;
    keywords.push(...fact.split("|"));
  }
  if (words !== 0) throw new UnknownWord(`the keyword flag ${words}`);
  if (keywords.length > 0) add({ needs: [{ any: keywords }], states: [] });
  return { ...out, thorns, keywords };
}

const tagsOf = (mod: PobMod): PobTag[] => Object.entries(mod).filter(([key]) => /^\d+$/.test(key)).map(([, tag]) => tag as PobTag);
const GAIN = /^(Physical|Elemental|Fire|Cold|Lightning)?DamageGainAs(Physical|Fire|Cold|Lightning|Chaos|Random)$/;
const ELEMENTS = ["Fire", "Cold", "Lightning"] as const;

function gainEffect([, from, to]: RegExpExecArray, percent: number): TreeEffect {
  const sources = from === undefined ? (["All"] as const) : from === "Elemental" ? ELEMENTS : [from as "Physical"];
  const targets = to === "Random" ? ELEMENTS : [to as "Fire"];
  const changes: EffectChange[] = sources.flatMap((source) => targets.filter((target) => target !== source).map((target) => ({ from: source, to: target, percent, kind: "gain as extra" as const })));
  const needs: Need[] = [{ any: from === undefined ? ["damage"] : sources.map((source) => `deals:${source}`) }];
  return { topic: "extra-damage", ...(targets.includes("Fire") ? {} : { about: ["other-damage-gain" as const] }), needs, states: [], changes };
}

const isHarm = (value: unknown, better: 1 | -1 | 0): boolean => typeof value === "number" && value * better < 0;

function withConditions(effect: TreeEffect, conditions: readonly Conditions[], harm: boolean): TreeEffect {
  const needs = [...effect.needs];
  const states = [...effect.states];
  for (const more of conditions) {
    for (const need of more.needs) if (!needs.some(({ any, not }) => any.join() === need.any.join() && not === need.not)) needs.push(need);
    for (const state of more.states) if (!states.some(({ any, not }) => any.join() === state.any.join() && not === state.not)) states.push(state);
  }
  // "A or B" adds nothing if a different condition is A. Example: the slot of "from Equipped Shield" can also have a Focus.
  const narrow = states.filter((one) => one.not === true || !states.some((other) => other !== one && other.not !== true && other.any.length < one.any.length && other.any.every((id) => one.any.includes(id))));
  const about = [...new Set([...(effect.about ?? []), ...conditions.flatMap((more) => more.about ?? [])])].filter((topic) => topic !== effect.topic);
  return { ...effect, ...(about.length === 0 ? {} : { about }), needs, states: narrow, ...(harm ? { harm: true } : {}) };
}

/** The topic for one ailment, when the keyword names only that ailment. */
const AILMENT_TOPICS: Readonly<Record<string, "poison" | "bleeding" | "ignite">> = { "causes:Poison": "poison", "causes:Bleeding": "bleeding", "causes:Ignite": "ignite" };

/**
 * A line about the fact "type" also works for a skill whose game text says that the change applies to it ("Modifiers to X apply to Y", reviewed-facts.ts).
 * The text about Projectile Damage is about the damage and not about the Hits, so a line about Hits does not use it.
 */
const APPLIED: Readonly<Record<string, readonly (readonly [type: string, change: string])[]>> = {
  ProjectileSpeed: [["Projectile", "Projectile Speed"]],
  ProjectileCount: [["Projectile", "the number of Projectiles"]],
  TwoAdditionalProjectilesChance: [["Projectile", "the number of Projectiles"]],
  SurpassingProjectileChance: [["Projectile", "the number of Projectiles"]],
  CooldownRecovery: [["Cooldown|AffectedByCooldownRate", "Cooldown Recovery Rate"]],
  EnemyCurseLimit: [["AppliesCurse", "the number of Curses"]],
  Speed: [["Attack", "increases to Attack Speed"]],
  MeleeWeaponRangeMetre: [["Strike", "Strike Range"]],
  UnarmedRangeMetre: [["Strike", "Strike Range"]],
  Damage: [["Projectile", "Projectile Damage"], ["Warcry", "damage with Warcries"]],
};
function withApplied(effect: TreeEffect, { name, type: kind }: PobMod): TreeEffect {
  const changes = APPLIED[name];
  if (changes === undefined || (name === "Damage" && effect.needs.some(({ any }) => any.join() === "Hit"))) return effect;
  // The text is only about increases to Attack Speed.
  if (name === "Speed" && (effect.topic !== "attack-speed" || effect.harm === true || kind !== "INC")) return effect;
  return { ...effect, needs: effect.needs.map((need) => { const found = need.not ? undefined : changes.find(([type]) => type === need.any.join("|")); return found === undefined ? need : { any: [`applies:${found[1]}`, ...need.any] }; }) };
}

/** The effects of one effect of Path of Building. */
export function readMod(mod: PobMod): TreeEffect[] {
  const nested = (mod.value as { mod?: PobMod } | undefined)?.mod;
  const outer = tagsOf(mod).map((tag) => readTag(tag, false));
  const flags = readFlags(mod);
  const all: Conditions[] = [...outer, flags];

  if (mod.name === "MinionModifier") {
    const inner = nested!;
    const companions = outer.some(({ needs }) => needs.some(({ any }) => any.includes("CreatesCompanion")));
    const word = WORDS.get(inner.name);
    if (word === undefined && !MINION_WORDS.has(inner.name) && GAIN.exec(inner.name) === null) throw new UnknownWord(`the minion effect ${inner.name}`);
    const [base] = parseEffects(companions ? "companions [CreatesCompanion]" : "minions [CreatesMinion|CommandsMinions]");
    return [withConditions(base!, [...outer, ...tagsOf(inner).map((tag) => ({ ...readTag(tag, false), about: [] }))], isHarm(inner.value, word?.better ?? 1))];
  }
  if (mod.name === "EnemyModifier") {
    const inner = nested!;
    const word = ENEMY_WORDS[inner.name];
    if (word === undefined) throw new UnknownWord(`the enemy effect ${inner.name}`);
    const more = [...all, ...tagsOf(inner).map((tag) => readTag(tag, true)), ...(tagsOf(mod).some(({ var: name }) => name !== undefined && OF_THE_ENEMY.has(name)) ? tagsOf(mod).map((tag) => readTag(tag, true)) : [])];
    const states = more.map((one) => ({ ...one, states: one.states.filter(({ any }) => !(any.length === 1 && OF_THE_ENEMY.has(any[0]!))) }));
    return parseEffects(word[0]).map((effect) => withConditions(effect, states, isHarm(inner.value, word[1])));
  }
  if (mod.name === "ExtraAura" || mod.name === "ExtraAuraEffect") {
    const inner = nested!;
    // "parent" is you, so its condition is not a condition of the ally. The effect is still about it.
    const more: Conditions[] = [...all, ...tagsOf(inner).map((tag) => (tag.actor === "parent" ? { needs: [], states: [], about: readTag(tag, false).about ?? [] } : readTag(tag, false)))];
    if ((mod.value as { onlyAllies?: boolean }).onlyAllies === true) {
      const own = WORDS.get(inner.name);
      if (own === undefined) throw new UnknownWord(`the ally effect ${inner.name}`);
      // The states of the effect itself, for example a weapon in your main hand.
      return [withConditions(parseEffects("allies {HaveAlly}")[0]!, [...more, { needs: [], states: own.effects.flatMap(({ states }) => states) }], false)];
    }
    return readMod(inner.name.startsWith("Multiplier:") ? { ...inner, 1: { type: "Global" } } : inner).map((effect) => withConditions(effect, more, false));
  }
  if (mod.name === "GemProperty") {
    const value = mod.value as { key: string; keyword: string; value: number; gemRequirements?: Record<string, number> };
    const attribute = { reqStr: "Strength", reqDex: "Dexterity", reqInt: "Intelligence" }[Object.keys(value.gemRequirements ?? {})[0] ?? ""];
    const types: Readonly<Record<string, string>> = { cold: " [Cold]", fire: " [Fire]", chaos: " [Chaos]", trap: " [ThrowsTrap]", all: "" };
    const need = types[value.keyword];
    if (need === undefined || !["level", "quality"].includes(value.key)) throw new UnknownWord(`the gem property ${value.key} of ${value.keyword}`);
    return parseEffects(`${value.key === "level" ? "skill-level" : "quality"}${need}${attribute === undefined ? "" : ` [requires:${attribute}]`}`);
  }
  // The skill of the node itself. "ExtraSkill" is its effect. "ExplodeMod" is the effect of "CanExplode", with its conditions.
  if (mod.name === "ExtraSkillMod" || mod.name === "CanExplode") return [];

  const gain = GAIN.exec(mod.name);
  if (gain !== null) return [withConditions(gainEffect(gain, mod.value as number), all, isHarm(mod.value, 1))];
  const word = WORDS.get(mod.name);
  if (word === undefined) throw new UnknownWord(`the effect ${mod.name}`);
  const harm = isHarm(mod.value, word.better);
  if (flags.thorns) {
    const gives = mod.name === "PhysicalMin" || mod.name === "PhysicalMax";
    // Some skills use the changes to Thorns damage for their own damage. Their text says so, also if the data has no number for the damage.
    const applied = mod.name === "Damage" && mod.type === "INC" ? parseEffects("damage @thorns [applies:Thorns damage]") : [];
    return [...parseEffects(gives ? "thorns >HaveThorns" : mod.name === "DamageLifeLeech" ? "thorns @life-leech {HaveThorns} >LeechingLife" : "thorns {HaveThorns}"), ...applied].map((effect) => withConditions(effect, outer, harm));
  }
  // The equipment gives the Parry skill. The player does not select it.
  if (tagsOf(mod).some(({ type, skillName }) => type === "SkillName" && skillName === "Parry")) return [withConditions(parseEffects("parry {Parry}")[0]!, [], harm)];
  return word.effects.map((effect) => {
    let one = effect;
    // Attack Speed and Cast Speed have one name in Path of Building, with a different flag.
    if (mod.name === "Speed" && (mod.flags ?? 0) % 2 === 1) one = { ...effect, topic: "attack-speed" };
    else if (mod.name === "Speed" && Math.floor((mod.flags ?? 0) / 0x10) % 2 === 1) one = { ...effect, topic: "cast-speed" };
    if (one.topic === "ailment" && flags.keywords.length === 1 && AILMENT_TOPICS[flags.keywords[0]!] !== undefined) one = { ...effect, topic: AILMENT_TOPICS[flags.keywords[0]!]!, needs: [] };
    else if (one.topic === "ailment" && flags.keywords.length > 0) one = { ...effect, needs: [] };
    // The keyword Trap: "Traps arm 0.4 seconds after landing, affected by modifiers to Detonation Time". Only a line about Traps gets this, so the lines about Grenades do not name Traps.
    if (mod.name === "DetonationTime" && flags.keywords.includes("ThrowsTrap")) one = { ...effect, needs: effect.needs.map((need) => ({ ...need, any: [...need.any, "ThrowsTrap"] })) };
    // The Magnitude of a Damaging Ailment is its damage per second (VERIFIED DATA: the keywords Poison, Bleeding and Ignite).
    if (mod.name === "AilmentMagnitude" && flags.keywords.length > 0 && flags.keywords.every((fact) => AILMENT_TOPICS[fact] !== undefined)) one = { ...one, about: ["damage-over-time"] };
    const amount = AMOUNTS.has(mod.name) ? AMOUNT_TYPES[mod.type] : undefined;
    return withApplied(withConditions(amount === undefined ? one : { ...one, amount }, all, harm), mod);
  });
}
