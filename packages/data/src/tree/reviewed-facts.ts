// The facts of a skill that only the game text gives, because no type of the game data means exactly this (phase 4.2B, X1 and the audit of the types).
// DETONATED_REVIEW: which skills a Detonator Skill detonates: the skill itself, or its gas cloud, its bolts or its spearhead.
// The game data has a type for a Detonator ("Detonator") and for a Detonation Time ("DetonatesAfterTime"), but no type for a skill that a Detonator detonates.
// The type "CreatesGasCloud" has only 8 of the skills. Thus this list has one decision for each skill whose game text names a Detonator Skill or Oil.
// "text" is a part of the raw game text of the skill (VERIFIED DATA). A mark such as [Detonator|Detonated] says which keyword the word means.
// REVIEWED_FACTS: the other facts. A type of the game data is missing for the skill, or the type does not settle the fact.
// Each skill can have more than one part (granted skill), and each part more than one stat set. A text can be about one stat set only: then the decision names it in "of".
// A test looks for each text in the pinned data, and it finds each skill that needs a decision and has none: namesDetonator and FACT_RULES say which skills these are.
import type { DamageType } from "../mechanics/ailments.js";
import type { SkillObject } from "../objects/schemas.js";

/** "if Poisoned": the part that a Detonator detonates exists only if the target is Poisoned. */
export type DetonatedDecision = "yes" | "if Poisoned" | "no" | "not known";
export interface DetonatedReview {
  skillId: string;
  /** The granted skill that deals the damage of the detonation. */
  partId: string;
  name: string;
  decision: DetonatedDecision;
  reason: string;
  text: string;
}

const GEM = "Metadata/Items/Gem/";
const GEMS = "Metadata/Items/Gems/";
const CLOUD = "The Detonator Skill makes the gas cloud explode.";
const POISON_CLOUD = "The Detonator Skill makes the gas cloud explode. The skill makes the cloud only at a Poisoned target.";
const ONLY_DETONATOR = "The skill is a Detonator. No text says that a different Detonator makes it explode.";
const OIL = "The keyword Detonator says that Oil explodes. The keyword Oil and the skill say that a Detonator Ignites Oil. No text says if this is a detonation of the skill.";

export const DETONATED_REVIEW: readonly DetonatedReview[] = [
  { skillId: `${GEM}SkillGemAscendancyPoisonousConcoction`, partId: "AcidicConcoctionPlayer", name: "Acidic Concoction", decision: "if Poisoned", reason: POISON_CLOUD, text: "if hitting a target that is [Poison|Poisoned]. The cloud will explode if hit by a [Detonator] Skill" },
  { skillId: `${GEM}SkillGemBlackPowderBlitz`, partId: "BlackPowderBlitzReservationPlayer", name: "Black Powder Blitz", decision: "no", reason: ONLY_DETONATOR, text: "The explosion will cause any [Grenade|Grenades] in its area of effect to also explode" },
  { skillId: `${GEM}SkillGemDetonateMinion`, partId: "DestructiveLinkSkeletonBombadierMinion", name: "Detonate Minion", decision: "no", reason: ONLY_DETONATOR, text: "Detonate an allied [Minion] whose current Life is below a threshold" },
  { skillId: `${GEM}SkillGemDetonatingArrow`, partId: "DetonatingArrowPlayer", name: "Detonating Arrow", decision: "no", reason: ONLY_DETONATOR, text: "the arrow will create a [Detonator|Detonating] explosion at the end of its flight" },
  { skillId: `${GEM}SkillGemExplosiveGrenade`, partId: "ExplosiveGrenadePlayer", name: "Explosive Grenade", decision: "no", reason: ONLY_DETONATOR, text: "unleashes a devastating fiery blast when its fuse expires" },
  { skillId: `${GEM}SkillGemExplosiveShot`, partId: "ExplosiveShotPlayer", name: "Explosive Shot", decision: "no", reason: ONLY_DETONATOR, text: "cause any [Grenade|Grenades] in its area of effect to also explode" },
  { skillId: `${GEM}SkillGemExplosiveSpear`, partId: "ExplosiveSpearPlayer", name: "Explosive Spear", decision: "yes", reason: "The Spear explodes if a Detonator Skill detonates it.", text: "will explode at the end of its [DetonationTime|Detonation Time] or if [Detonator|Detonated]" },
  { skillId: `${GEM}SkillGemGasArrow`, partId: "GasArrowPlayer", name: "Gas Arrow", decision: "yes", reason: CLOUD, text: "The cloud will detonate if hit by a [Detonator] Skill" },
  { skillId: `${GEM}SkillGemGasGrenade`, partId: "ToxicGrenadePlayer", name: "Gas Grenade", decision: "yes", reason: CLOUD, text: "[Detonator|Detonator] skills will cause the cloud to explode" },
  { skillId: `${GEM}SkillGemOilBarrage`, partId: "OilBarragePlayer", name: "Oil Barrage", decision: "not known", reason: OIL, text: "creating [OilGround|Oil Ground] where the [Projectile|Projectiles] land" },
  { skillId: `${GEM}SkillGemOilGrenade`, partId: "OilGrenadePlayer", name: "Oil Grenade", decision: "not known", reason: OIL, text: "Oil created this way can be [Ignite|Ignited] by [Detonator] Skills or [IgnitedGround|Ignited Ground]" },
  { skillId: `${GEM}SkillGemReleaseToxins`, partId: "ReleaseToxinsPlayer", name: "Release Toxins", decision: "yes", reason: CLOUD, text: "The cloud will explode if hit by a [Detonator] Skill" },
  { skillId: `${GEM}SkillGemStormLance`, partId: "StormLancePlayer", name: "Storm Lance", decision: "yes", reason: "The Spear fires all its bolts if a Detonator Skill detonates it.", text: "If the [Spear] is [Detonator|Detonated] by another Skill, it immediately unleashes a volley of bolts" },
  { skillId: `${GEM}SkillGemStormblastBolts`, partId: "StormblastBoltsPlayer", name: "Stormblast Bolts", decision: "yes", reason: "The Detonator Skill makes the bolts explode.", text: "[Lightning] beams and [Detonator] Skills will cause these bolts to explode" },
  { skillId: `${GEM}SkillGemThunderousLeap`, partId: "ThunderousLeapPlayer", name: "Thunderous Leap", decision: "no", reason: ONLY_DETONATOR, text: "emitting a [Lightning]-charged shockwave" },
  { skillId: `${GEM}SkillGemWyvernFlameBreath`, partId: "WyvernFlameBreathPlayer", name: "Flame Breath", decision: "no", reason: ONLY_DETONATOR, text: "immolating enemies with a jet of fire" },
  { skillId: `${GEMS}SkillGemClusterTrap`, partId: "ClusterTrapPlayer", name: "Cluster Trap", decision: "yes", reason: "The bombs explode if a Detonator Skill detonates them.", text: "The bombs explode after a delay, or when [Detonator|Detonated]" },
  { skillId: `${GEMS}SkillGemCorpseCloud`, partId: "CorpseCloudPlayer", name: "Decompose", decision: "yes", reason: CLOUD, text: "[Detonator] Skills will explode the gas cloud" },
  { skillId: `${GEMS}SkillGemCorpsewadeCorpseCloud`, partId: "CorpsewadeCorpseCloudPlayer", name: "Decompose", decision: "yes", reason: CLOUD, text: "[Detonator] Skills will explode the gas cloud" },
  { skillId: `${GEMS}SkillGemDetonate`, partId: "DetonatePlayer", name: "Detonate", decision: "no", reason: ONLY_DETONATOR, text: "[Trigger] your placed [Trap|Traps] within a large area, causing them to detonate" },
  { skillId: `${GEMS}SkillGemDetonateDead`, partId: "DetonateDeadPlayer", name: "Detonate Dead", decision: "no", reason: ONLY_DETONATOR, text: "Cause a [Corpse] to violently explode" },
  { skillId: `${GEMS}SkillGemFireTrap`, partId: "FireTrapPlayer", name: "Fire Trap", decision: "no", reason: ONLY_DETONATOR, text: "deals [Fire] damage when [Trigger|Triggered]" },
  { skillId: `${GEMS}SkillGemPestilentVolley`, partId: "PestilentVolleyPlayer", name: "Pestilent Volley", decision: "if Poisoned", reason: POISON_CLOUD, text: "The cloud will explode if hit by a [Detonator] Skill" },
  { skillId: `${GEMS}SkillGemPoisonTrap`, partId: "PoisonTrapPlayer", name: "Poison Trap", decision: "yes", reason: CLOUD, text: "The cloud will explode if hit by a [Detonator] Skill" },
  { skillId: `${GEMS}SkillGemRapidAssault`, partId: "RapidAssaultPlayer", name: "Rapid Assault", decision: "yes", reason: "The Detonator Skill makes the spearheads explode.", text: "[Detonator] Skills will cause the stuck spearheads to explode" },
  { skillId: `${GEMS}SkillGemRollingMagma`, partId: "RollingMagmaPlayer", name: "Rolling Magma", decision: "no", reason: ONLY_DETONATOR, text: "Impacts on [MoltenFissure|Molten Fissures] or Volcanos will activate them" },
  { skillId: `${GEMS}SkillGemSkeletalArsonist`, partId: "SummonSkeletalArsonistsPlayer", name: "Skeletal Arsonist", decision: "no", reason: ONLY_DETONATOR, text: "Skeletal Arsonists that can detonate other [Minion|Minions] on [Command]" },
];

const NAMING_KEYWORDS: readonly string[] = ["Detonator", "Oil", "OilGround"];
/** Does the game text of the skill name a Detonator Skill or Oil? Each such skill needs a decision. */
export const namesDetonator = ({ keywords }: Pick<SkillObject, "keywords">): boolean => keywords.some(({ id }) => NAMING_KEYWORDS.includes(id));

/**
 * How the review writes a fact: a type of the game data, or a fact with an entry in FACT_WORDS. "over time:Cold": the type of the damage over time.
 * "damage" and "deals:Cold": the damage that only the text gives, because the data has no number for it. "unscalable damage", "fixed speed" and "movement speed" stop a line about the damage or the speed (match.ts).
 */
export type ReviewedFactName =
  | "AppliesDecay" | "ConsumesCharges" | "TamesBeasts" | "CreatesCompanion" | "CreatesMinion" | "ConsumesInfusion" | "FireInfusion" | "ColdInfusion" | "LightningInfusion" | "MakesFireInfusion" | "MakesColdInfusion" | "MakesLightningInfusion" | "MaximumFireInfusions"
  | "MoltenFissures" | "DamageOverTime" | "over time:Cold" | "over time:Physical" | "SkillConsumesShock" | "Hazard" | "CommandsMinions" | "PerformsFinalStrike" | "CreatesGroundEffect"
  | "NonWeaponAttack" | "TriggersOtherSkill" | "GeneratesEnergy" | "Projectile" | "ProjectilesNumberModifiersNotApplied" | "Limit" | "Duration" | "Area" | "InfusionRemnants" | "Hit" | "damage" | `deals:${DamageType}` | "unscalable damage" | "fixed speed" | "movement speed" | `applies:${string}`;

/**
 * A fact of a part. "yes" adds it for the match. "not known" also wins over a type of the game data. "no" changes no answer: the types already say it.
 * The list has "no" only so that each skill of FACT_RULES has a decision.
 */
export interface ReviewedFact {
  facts: readonly ReviewedFactName[];
  decision: "yes" | "no" | "not known";
  skillId: string;
  partId: string;
  name: string;
  reason: string;
  /**
   * The parts of the skill that the text is about, with the names of the stat sets ("main": the set has no name). It is there if only some stat sets of a granted skill have the text.
   * A limit on such a part does not change the answer for the skill, because the other parts do not have the limit. Thus its decision is "no".
   */
  of?: readonly string[];
  /** The game text with its marks, from the pinned skill data. "": the data has no text for this part. */
  text: string;
}

const USES = "The skill uses an Infusion of this element.";
const MAKES = "The skill makes an Infusion of this element.";
const VERISIUM = "A Verisium Infusion replaces each Infusion. The text does not settle if more Infusions of only one element raise its limit.";
const CAPTURE = "The gem becomes a skill that makes a Companion. The keyword Companion says that a Companion is a Minion.";
const MOLTEN = "The skill makes Molten Fissures.";
const OTHER_FISSURE = "The text names a Fissure, but no Molten Fissure.";
const OVER_TIME = "The skill also deals damage over time.";
const OTHER_OVER_TIME = "The text is about the damage over time of other skills.";
const POISON_ONLY = "The text is about more damage of a Poison. Poison is an ailment.";
const FINAL = "The text does not use the keyword Final Strike.";
const GAS = "The text names a gas cloud. No text says if this is a Ground Surface.";
const NO_SURFACE = "The type says that it makes a ground effect. The text names no Ground Surface.";
const SURFACE = "The skill makes a Ground Surface.";
const USES_SURFACE = "It uses a Ground Surface of a different skill, or it makes none.";
const TRIGGERS = "The skill Triggers a different skill.";
const APPLIES = "The text says that changes to it apply to the skill.";
const TYPE_SAYS_IT = "The answer does not need it. The text gives one more effect to lines that already work.";
const NO_PROJECTILE_TYPE = "The text or a type is about its Projectiles, but the type Projectile is missing. This can be the intention of the game.";
const OWN_DURATION = "The text gives a duration, but the type Duration is missing. No text says if changes to the duration apply.";
const OWN_AREA = "The text gives a radius, but the type Area is missing. No text says if changes to the area apply.";
const SECOND_PART = "The text is only about the second part of the skill. The main part has no such text.";
const NO_CHANGE = "The text says that changes do not apply.";
const MOVES = "The text says that movement speed changes the speed of the skill, and Attack Speed does not.";
const STORED = "The skill deals stored damage. No text says if changes to your damage apply.";
const UNSCALABLE = "The text says that the damage is unscalable.";
const ADDED_UNSCALABLE = "The text is only about additional damage. The skill also has damage that is not unscalable.";
const TRAP_DAMAGE = "The part that throws the Trap is a Hazard. No text says if its damage is also the damage of a Hazard.";
const DATA_GAP = "The text says it, and the data has no type for it.";

export const REVIEWED_FACTS: readonly ReviewedFact[] = [
  { facts: ["AppliesDecay"], decision: "yes", skillId: `${GEM}SkillGemHeraldOfChayula`, partId: "HeraldOfChayulaPlayer", name: "Herald of Chayula", reason: DATA_GAP, text: "Makes your non-[Herald] [Attack] [Hit|Hits] inflict [Decay]" },
  { facts: ["ConsumesCharges"], decision: "yes", skillId: `${GEM}SkillGemChargeInfusion`, partId: "ChargeRegulationPlayer", name: "Charge Regulation", reason: DATA_GAP, text: "maintaining the [Buff] Consumes [Charges] every few seconds" },
  { facts: ["ConsumesCharges"], decision: "yes", skillId: `${GEM}SkillGemTriggeredAbyssalApparition`, partId: "TriggeredAbyssalApparitionPlayer", name: "Abyssal Apparition", reason: DATA_GAP, text: "Consume a [Charges|Power Charge] when you cast a damaging [Spell]" },
  { facts: ["ConsumesCharges"], decision: "yes", skillId: `${GEMS}SkillGemFerociousRoar`, partId: "FerociousRoarMetaPlayer", name: "Ferocious Roar", reason: DATA_GAP, text: "cooldown can be bypassed by expending an [Charges|Endurance Charge]" },
  { facts: ["ConsumesCharges"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredCraterFromEnduranceCharge`, partId: "TriggeredCraterFromEnduranceChargePlayer", name: "Crater", reason: DATA_GAP, text: "Spends an [Charges|Endurance Charge]" },
  { facts: ["ConsumesCharges"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredMoonbeamFromPowerCharge`, partId: "TriggeredMoonbeamFromPowerChargePlayer", name: "Moonbeams", reason: DATA_GAP, text: "Spend a [Charges|Power Charge]" },
  { facts: ["FireInfusion"], decision: "yes", skillId: `${GEM}SkillGemFireball`, partId: "FireballPlayer", name: "Fireball", reason: USES, text: "[Consume|Consumes] a [Fire] [ElementalInfusion|Infusion] if possible" },
  { facts: ["FireInfusion"], decision: "yes", skillId: `${GEMS}SkillGemBallLightning`, partId: "BallLightningPlayer", name: "Ball Lightning", reason: USES, text: "Consumes a [Fire] [ElementalInfusion|Infusion] if possible" },
  { facts: ["FireInfusion"], decision: "yes", skillId: `${GEMS}SkillGemCandlemakersIncinerate`, partId: "CandlemakersIncineratePlayer", name: "Candlemaker's Incinerate", reason: USES, text: "[Consume|Consumes] a [Fire] [ElementalInfusion|Infusion] if possible" },
  { facts: ["FireInfusion"], decision: "yes", skillId: `${GEMS}SkillGemComet`, partId: "CometPlayer", name: "Comet", reason: USES, text: "[Consume|Consumes] a [Fire] [ElementalInfusion|Infusion] if possible" },
  { facts: ["FireInfusion"], decision: "yes", skillId: `${GEMS}SkillGemIncinerate`, partId: "IncineratePlayer", name: "Incinerate", reason: USES, text: "[Consume|Consumes] a [Fire] [ElementalInfusion|Infusion] if possible" },
  { facts: ["FireInfusion", "MakesFireInfusion"], decision: "yes", skillId: `${GEM}SkillGemLivingBombPlayer`, partId: "LivingBombPlayer", name: "Living Bomb", reason: MAKES, text: "leaving behind a [ElementalInfusion|Fire Infusion] [Remnant]" },
  { facts: ["ColdInfusion"], decision: "yes", skillId: `${GEM}SkillGemFrostDarts`, partId: "FrostDartsPlayer", name: "Frost Darts", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion"], decision: "yes", skillId: `${GEMS}SkillGemArohonguiBloodMoon`, partId: "ArohonguiBloodMoonPlayer", name: "Arohongui's Bloodmoon", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion"], decision: "yes", skillId: `${GEMS}SkillGemIceNova`, partId: "IceNovaPlayer", name: "Ice Nova", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion"], decision: "yes", skillId: `${GEMS}SkillGemShardOfWinter`, partId: "ShardOfWinterPlayer", name: "Shard of Winter", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion"], decision: "yes", skillId: `${GEMS}SkillGemSpark`, partId: "SparkPlayer", name: "Spark", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion", "ConsumesInfusion"], decision: "yes", skillId: `${GEM}SkillGemUniqueEarthboundTriggeredSpark`, partId: "UniqueEarthboundTriggeredSparkPlayer", name: "Spark", reason: USES, text: "[Consume|Consumes] a [Cold] [ElementalInfusion|Infusion] if possible" },
  { facts: ["ColdInfusion", "MakesColdInfusion"], decision: "yes", skillId: `${GEMS}SkillGemFrostBomb`, partId: "FrostBombPlayer", name: "Frost Bomb", reason: MAKES, text: "leaving behind a [Cold] [ElementalInfusion|Infusion]" },
  { facts: ["LightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemArc`, partId: "ArcPlayer", name: "Arc", reason: USES, text: "[Consume|Consumes] a [Lightning] [ElementalInfusion|Infusion] if possible" },
  { facts: ["LightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemEmberFusillade`, partId: "EmberFusilladePlayer", name: "Ember Fusillade", reason: USES, text: "[Consume|Consumes] a [Lightning] [ElementalInfusion|Infusion] if possible" },
  { facts: ["LightningInfusion", "ConsumesInfusion"], decision: "yes", skillId: `${GEM}SkillGemUniqueDuskVigilTriggeredBlazingCluster`, partId: "UniqueDuskVigilTriggeredBlazingClusterPlayer", name: "Ember Fusillade", reason: USES, text: "[Consume|Consumes] a [Lightning] [ElementalInfusion|Infusion] if possible" },
  { facts: ["LightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemFlameWall`, partId: "FlameWallPlayer", name: "Flame Wall", reason: USES, text: "[Consume|Consumes] a [Lightning] [ElementalInfusion|Infusion] if possible" },
  { facts: ["LightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemFrostWall`, partId: "FrostWallPlayer", name: "Frost Wall", reason: USES, text: "Consumes a [Lightning] [ElementalInfusion|Infusion] if possible" },
  { facts: ["LightningInfusion", "MakesLightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemLightningWarp`, partId: "LightningWarpPlayer", name: "Lightning Warp", reason: MAKES, text: "Creates a [Lightning] [ElementalInfusion|Infusion] on successful use" },
  { facts: ["LightningInfusion", "MakesLightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemOrbOfStorms`, partId: "OrbOfStormsPlayer", name: "Orb of Storms", reason: MAKES, text: "leaves behind a [ElementalInfusion|Lightning Infusion] [Remnant]" },
  { facts: ["FireInfusion", "ColdInfusion", "LightningInfusion"], decision: "yes", skillId: `${GEMS}SkillGemFirestorm`, partId: "FirestormPlayer", name: "Firestorm", reason: USES, text: "Can [Consume] all three types of [ElementalInfusion|Elemental Infusion]" },
  { facts: ["FireInfusion", "MakesFireInfusion"], decision: "yes", skillId: `${GEM}SkillGemSiphonElements`, partId: "SiphonElementsPlayer", name: "Siphon Elements", reason: MAKES, text: "to spawn a [Fire] [Remnant] on [Ignite|Igniting]" },
  { facts: ["ColdInfusion", "MakesColdInfusion"], decision: "yes", skillId: `${GEM}SkillGemSiphonElements`, partId: "SiphonElementsPlayer", name: "Siphon Elements", reason: MAKES, text: "to spawn a [Cold] [Remnant] on [Freeze|Freezing]" },
  { facts: ["LightningInfusion", "MakesLightningInfusion"], decision: "yes", skillId: `${GEM}SkillGemSiphonElements`, partId: "SiphonElementsPlayer", name: "Siphon Elements", reason: MAKES, text: "to spawn a [Lightning] [Remnant] on [Shock|Shocking]" },
  { facts: ["FireInfusion", "ColdInfusion", "LightningInfusion", "MakesFireInfusion", "MakesColdInfusion", "MakesLightningInfusion"], decision: "not known", skillId: `${GEM}SkillGemColdSnap`, partId: "SnapPlayer", name: "Snap", reason: "The text does not name the element of the Infusion.", text: "leaves behind an [ElementalInfusion|Infusion] [Remnant]" },
  { facts: ["FireInfusion", "ColdInfusion", "LightningInfusion"], decision: "not known", skillId: `${GEMS}SkillGemSkyfall`, partId: "SkyfallPlayer", name: "Skyfall", reason: VERISIUM, text: "[Consume|Consumes] a [VerisiumInfusion|Verisium Infusion]" },
  { facts: ["FireInfusion", "ColdInfusion", "LightningInfusion"], decision: "not known", skillId: `${GEMS}SkillGemPoweredByVerisium`, partId: "PoweredByVerisiumPlayer", name: "Powered by Verisium", reason: VERISIUM, text: "generate [VerisiumInfusion|Verisium Infusions]" },
  { facts: ["MaximumFireInfusions"], decision: "yes", skillId: `${GEMS}SkillGemSummonSpiritOfNgamahu`, partId: "SummonSpiritOfNgamahuPlayer", name: "Spirit of Ngamahu", reason: "The skill makes and uses no Infusion. Its limit is your maximum Fire Infusions.", text: "is equal to your maximum [ElementalInfusion|Fire Infusions]" },
  { facts: ["CreatesCompanion", "CreatesMinion"], decision: "yes", skillId: `${GEM}SkillGemTameBeast`, partId: "TameBeastPlayer", name: "Tame Beast", reason: CAPTURE, text: "transforming the gem to instead allow you to summon the [MonsterCategory|Beast] as a [Reviving] [Companion]" },
  { facts: ["CreatesCompanion", "CreatesMinion"], decision: "yes", skillId: `${GEM}SkillGemPrimalAvatar`, partId: "PrimalAvatarPlayer", name: "Primal Avatar", reason: CAPTURE, text: "transforming the gem to instead allow you to summon the [MonsterCategory|Beast] as a [Reviving] [Companion]" },
  { facts: ["TamesBeasts"], decision: "yes", skillId: `${GEM}SkillGemTameBeast`, partId: "TameBeastPlayer", name: "Tame Beast", reason: "It is the skill that the lines name.", text: "it will be captured by this gem" },
  { facts: ["TamesBeasts"], decision: "not known", skillId: `${GEM}SkillGemPrimalAvatar`, partId: "PrimalAvatarPlayer", name: "Primal Avatar", reason: "It captures a Beast in the same way, but the lines name Tame Beast and Tamed Beasts.", text: "it will be captured by this gem" },
  { facts: ["TamesBeasts"], decision: "not known", skillId: `${GEMS}SkillGemSummonBeast`, partId: "SummonBeastPlayer", name: "Companion: {0}", reason: "It is the skill with a captured Beast. Its text does not say how the Beast was captured.", text: "Summon a [Reviving] [MonsterCategory|Beast] [Companion]" },
  { facts: ["CreatesCompanion"], decision: "no", skillId: `${GEMS}SkillGemGraveCommand`, partId: "GraveCommandPlayer", name: "His Grave Command", reason: "It makes a Soul Crystal. This is a different skill gem, and it has the type.", text: "captured and stored into a Soul Crystal Skill Gem" },
  { facts: ["CreatesCompanion"], decision: "not known", skillId: `${GEM}SkillGemHydra`, partId: "HydraPlayer", name: "Hydra Familiar", reason: "The text says companion without the mark of the keyword.", text: "a companion Hydra will rear up from your body" },
  { facts: ["MoltenFissures"], decision: "yes", skillId: `${GEM}SkillGemBearFuryOfTheMountain`, partId: "BearFuryOfTheMountainPlayer", name: "Fury of the Mountain", reason: MOLTEN, text: "creating [MoltenFissure|Molten Fissures]" },
  { facts: ["MoltenFissures"], decision: "yes", skillId: `${GEM}SkillGemForgeHammer`, partId: "ForgeHammerPlayer", name: "Forge Hammer", reason: MOLTEN, text: "releasing a number of [MoltenFissure|Molten Fissures]" },
  { facts: ["MoltenFissures"], decision: "yes", skillId: `${GEMS}SkillGemMoltenCrash`, partId: "MoltenCrashPlayer", name: "Molten Crash", reason: MOLTEN, text: "creating [MoltenFissure|Molten Fissures]" },
  { facts: ["MoltenFissures"], decision: "yes", skillId: `${GEMS}SkillGemVolcanicFissure`, partId: "VolcanicFissurePlayer", name: "Volcanic Fissure", reason: MOLTEN, text: "creating a branching [MoltenFissure|Molten Fissure]" },
  { facts: ["MoltenFissures"], decision: "yes", skillId: `${GEMS}SkillGemStarbornOnslaught`, partId: "StarbornOnslaughtPlayer", name: "Starborn Onslaught", reason: MOLTEN, text: "The impact releases [MoltenFissure|Fissures]" },
  { facts: ["MoltenFissures"], decision: "not known", skillId: `${GEMS}SkillGemTriggeredCraterFromEnduranceCharge`, partId: "TriggeredCraterFromEnduranceChargePlayer", name: "Crater", reason: "The text does not say if the Fissures are Molten Fissures.", text: "to create multiple Fissures when you [Slam]" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemRollingMagma`, partId: "RollingMagmaPlayer", name: "Rolling Magma", reason: "It activates Molten Fissures of a different skill.", text: "Impacts on [MoltenFissure|Molten Fissures] or Volcanos will activate them" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEM}SkillGemEntangle`, partId: "EntanglePlayer", name: "Entangle", reason: OTHER_FISSURE, text: "Conjures a rootbound fissure" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEM}SkillGemStormWave`, partId: "StormWavePlayer", name: "Storm Wave", reason: OTHER_FISSURE, text: "through the ground in a long fissure ahead of you" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemBladePlunge`, partId: "BladePlungePlayer", name: "Blade Plunge", reason: OTHER_FISSURE, text: "sending out multiple fissures that [Trigger] Buried Blade" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemEarthrend`, partId: "EarthrendPlayer", name: "Earthrend", reason: OTHER_FISSURE, text: "creating a damaging fissure" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemEarthshatter`, partId: "EarthshatterPlayer", name: "Earthshatter", reason: OTHER_FISSURE, text: "sending out a fissure" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemGlacialCascade`, partId: "GlacialCascadePlayer", name: "Glacial Cascade", reason: OTHER_FISSURE, text: "releasing an icy fissure" },
  { facts: ["MoltenFissures"], decision: "no", skillId: `${GEMS}SkillGemSunder`, partId: "SunderPlayer", name: "Sunder", reason: OTHER_FISSURE, text: "creating a roiling fissure" },
  { facts: ["DamageOverTime", "over time:Cold"], decision: "yes", skillId: `${GEMS}SkillGemBitterDead`, partId: "BitterDeadPlayer", name: "Bitter Dead", reason: OVER_TIME, text: "creating runes which deal additional [Cold] damage over time" },
  { facts: ["DamageOverTime", "over time:Physical"], decision: "yes", skillId: `${GEMS}SkillGemBladePlunge`, partId: "BladePlungePlayer", name: "Blade Plunge", reason: OVER_TIME, text: "[Physical] damage per second" },
  { facts: ["DamageOverTime", "over time:Physical"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredBloodNovaFromLifeFlask`, partId: "TriggeredBloodNovaFromLifeFlaskPlayer", name: "Blood Nova", reason: OVER_TIME, text: "[Physical] damage per second" },
  { facts: ["DamageOverTime", "over time:Physical"], decision: "yes", skillId: `${GEMS}SkillGemWorldcutter`, partId: "WorldcutterPlayer", name: "Worldcutter", reason: OVER_TIME, text: "[Physical] damage per second" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEMS}SkillGemSpiralingConspiracy`, partId: "SummonSpiralingConspiracyPlayer", name: "Spiralling Conspiracy", reason: "The flock is a Minion, so its damage is not the damage of the character.", text: "dealing damage over time in an area" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEM}SkillGemAscendancyCovenantOfGhorr`, partId: "CovenantOfGhorrPlayer", name: "Covenant of Ghorr", reason: OTHER_OVER_TIME, text: "deal more Damage over Time" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEM}SkillGemDarkEffigy`, partId: "DarkEffigyPlayer", name: "Dark Effigy", reason: OTHER_OVER_TIME, text: "enemies afflicted by [Chaos] damage over time [Debuff|Debuffs]" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEMS}SkillGemArchonOfChayula`, partId: "ArchonOfChayulaPlayer", name: "Archon of Chayula", reason: OTHER_OVER_TIME, text: "inflict a [Chaos] damage over time [Debuff]" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEM}SkillGemToxicDomain`, partId: "ToxicDomainPlayer", name: "Toxic Domain", reason: POISON_ONLY, text: "additional [Poison] damage per second" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEM}SkillGemToxicGrowth`, partId: "ToxicGrowthPlayer", name: "Toxic Growth", reason: POISON_ONLY, text: "additional [Poison] damage per second" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEMS}SkillGemPlagueBearer`, partId: "PlagueBearerPlayer", name: "Plague Bearer", reason: "It stores the damage of your Poisons, and then it deals the stored damage with a hit.", text: "of damage per second of [Poison|Poisons]" },
  { facts: ["DamageOverTime"], decision: "no", skillId: `${GEMS}SkillGemSerpentBearer`, partId: "SerpentBearerPlayer", name: "Serpent Bearer", reason: "It stores Venom per second, and then it deals the stored damage with a hit.", text: "Venom per second while [Sprint|Sprinting]" },
  { facts: ["SkillConsumesShock"], decision: "yes", skillId: `${GEM}SkillGemElementalSiphon`, partId: "ElementalSiphonPlayer", name: "Elemental Siphon", reason: "The skill itself Consumes the Shock.", text: "[Consume] [Shock] on [Hit]" },
  { facts: ["SkillConsumesShock"], decision: "no", skillId: `${GEM}SkillGemShardScavenger`, partId: "ShardScavengerPlayer", name: "Shard Scavenger", reason: "It has an effect when a different skill Consumes the Shock.", text: "upon [Consume|Consuming] [Freeze], [Shock], [Ignite]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandFireDjinnFlameRunes`, partId: "CommandFireDjinnFireRunesPlayer", name: "Ruzhan's Gambit", reason: "It has only the tag Hazard. The data has no text for it.", text: "" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemClusterTrap`, partId: "ClusterTrapPlayer", name: "Cluster Trap", reason: TRAP_DAMAGE, text: "Both the Trap and the bombs [Impale] enemies with shrapnel when they explode" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemConcussiveTrap`, partId: "ConcussiveTrapPlayer", name: "Concussive Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that emits a forceful blast wave when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemElectrocutionTrap`, partId: "ElectrocutionTrapPlayer", name: "Electrocution Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that discharges a blast of electricity when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemFireTrap`, partId: "FireTrapPlayer", name: "Fire Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that deals [Fire] damage when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemFreezingTrap`, partId: "FreezingTrapPlayer", name: "Freezing Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that emits an icy burst followed by a series of smaller explosions when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemFreezingTrap`, partId: "IceFragmentsFreezingTrapPlayer", name: "Freezing Trap", reason: TRAP_DAMAGE, text: "from a target [Trigger|Triggers] [Fragment|Ice Fragments]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemNullTrap`, partId: "NullTrapPlayer", name: "Null Trap", reason: TRAP_DAMAGE, text: "Throws a [Trap] that rips a hole in space when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemNullTrap`, partId: "EngulfedInDarknessPlayer", name: "Null Trap", reason: TRAP_DAMAGE, text: "The explosion deals [Attack] damage" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemPoisonTrap`, partId: "PoisonTrapPlayer", name: "Poison Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that spews [NecroticPoison|Poisonous] gas when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "not known", skillId: `${GEMS}SkillGemShrapnelTrap`, partId: "ShrapnelTrapPlayer", name: "Shrapnel Trap", reason: TRAP_DAMAGE, text: "Throw a [Trap] that sprays shards of metal when [Trigger|Triggered]" },
  { facts: ["Hazard"], decision: "no", skillId: `${GEMS}SkillGemAscendancyDartTraps`, partId: "ReleaseDartsPlayer", name: "Dart Traps", reason: "The Hazards of a different skill trigger it.", text: "when your [Hazard|Hazards] are activated" },
  { facts: ["Hazard"], decision: "no", skillId: `${GEMS}SkillGemIzarosPrototype`, partId: "IzarosPrototypePlayer", name: "Izaro's Prototype", reason: "It triggers the Hazards of a different skill.", text: "triggering and [Rearm|Rearming] the [Hazard|Hazards]" },
  { facts: ["CommandsMinions"], decision: "not known", skillId: `${GEM}SkillGemBeetleSwarm`, partId: "BeetleSwarmPlayer", name: "Beetle Swarm", reason: "It has only the tag Command. The text has no Command.", text: "to passively summon Beetle [Minion|Minions]" },
  { facts: ["PerformsFinalStrike"], decision: "not known", skillId: `${GEMS}SkillGemRapidAssault`, partId: "RapidAssaultPlayer", name: "Rapid Assault", reason: FINAL, text: "The final stab inflicts [Bleeding]" },
  { facts: ["PerformsFinalStrike"], decision: "not known", skillId: `${GEMS}SkillGemAscendancyApocalypse`, partId: "ApocalypseLightningPlayer", name: "Apocalypse", reason: FINAL, text: "times before final strike" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemAscendancyPoisonousConcoction`, partId: "AcidicConcoctionPlayer", name: "Acidic Concoction", reason: GAS, text: "creating a cloud of flammable [NecroticPoison|Poisonous] gas" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemGasArrow`, partId: "GasArrowPlayer", name: "Gas Arrow", reason: GAS, text: "creating a cloud of flammable gas" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemGasGrenade`, partId: "ToxicGrenadePlayer", name: "Gas Grenade", reason: GAS, text: "leaving behind a growing gas cloud" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemReleaseToxins`, partId: "ReleaseToxinsPlayer", name: "Release Toxins", reason: GAS, text: "Releases a cloud of [NecroticPoison|Poisonous] gas" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemCorpseCloud`, partId: "CorpseCloudPlayer", name: "Decompose", reason: GAS, text: "to create a cloud of flammable gas" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemCorpsewadeCorpseCloud`, partId: "CorpsewadeCorpseCloudPlayer", name: "Decompose", reason: GAS, text: "to create a cloud of flammable gas" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemPestilentVolley`, partId: "PestilentVolleyPlayer", name: "Pestilent Volley", reason: GAS, text: "create a Gas Cloud in the same area" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemPoisonTrap`, partId: "PoisonTrapPlayer", name: "Poison Trap", reason: GAS, text: "Cloud radius is" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemFrozenLocus`, partId: "FrozenLocusPlayer", name: "Frozen Locus", reason: NO_SURFACE, text: "to call forth an [IceCrystals|Ice Crystal]" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEM}SkillGemWyvernFlameBreath`, partId: "WyvernFlameBreathPlayer", name: "Flame Breath", reason: NO_SURFACE, text: "immolating enemies with a jet of fire" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemBearRampage`, partId: "BearRampagePlayer", name: "Rampage", reason: NO_SURFACE, text: "[Slam|Slamming] the ground as you run" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemGrimPillars`, partId: "GrimPillarsPlayer", name: "Grim Pillars", reason: NO_SURFACE, text: "to erupt from the ground around you" },
  { facts: ["CreatesGroundEffect"], decision: "not known", skillId: `${GEMS}SkillGemVileDisruption`, partId: "VileDisruptionPlayer", name: "His Vile Intrusion", reason: NO_SURFACE, text: "causing it to violently explode" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEM}SkillGemWolfArcticHowl`, partId: "WolfArcticHowlPlayer", name: "Arctic Howl", reason: SURFACE, text: "causes [Empowered] [Slam|Slams] to create [ChilledGround|Chilled Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemBastionOfLight`, partId: "BastionOfLightPlayer", name: "Bastion of Light", reason: SURFACE, text: "[ConsecratedGround|Consecrated Ground] is placed at your feet" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemDarkTempest`, partId: "DarkTempestPlayer", name: "His Dark Horizon", reason: SURFACE, text: "it creates slowly expanding [ChilledGround|Chilled Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemFuriousSlam`, partId: "FuriousSlamPlayer", name: "Furious Slam", reason: SURFACE, text: "leave behind [JaggedGround|Jagged Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemTheStarsAnswer`, partId: "TheStarsAnswerCometPlayer", name: "The Stars Answer", reason: SURFACE, text: "Larger stars leave [ChilledGround|Chilled Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredBloodNovaFromLifeFlask`, partId: "TriggeredBloodNovaFromLifeFlaskPlayer", name: "Blood Nova", reason: SURFACE, text: "leaves a pool of [BloodGround|Blood Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredThunderousImpact`, partId: "TriggeredThunderousImpactPlayer", name: "Thunderous Impact", reason: SURFACE, text: "leaving [ShockedGround|Shocked Ground] in the area" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemWalkingCalamity`, partId: "WalkingCalamityMeteorPlayer", name: "Walking Calamity", reason: SURFACE, text: "[IgnitedGround|Ignited Ground] duration is" },
  { facts: ["CreatesGroundEffect"], decision: "yes", skillId: `${GEMS}SkillGemWorldcutter`, partId: "WorldcutterPlayer", name: "Worldcutter", reason: SURFACE, text: "creates [BloodGround|Blood Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEM}SkillGemArcticCyclone`, partId: "ArcticCyclonePlayer", name: "Arctic Cyclone", reason: USES_SURFACE, text: "Overlapping an [ElementalGround|Elemental Ground Surface]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEM}SkillGemCyclone`, partId: "CyclonePlayer", name: "Cyclone", reason: USES_SURFACE, text: "Overlapping an [ElementalGround|Elemental Ground Surface]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEM}SkillGemTwister`, partId: "TwisterPlayer", name: "Twister", reason: USES_SURFACE, text: "Passing over [ElementalGround|Elemental Ground Surfaces]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEMS}SkillGemEyeOfWinter`, partId: "EyeOfWinterPlayer", name: "Eye of Winter", reason: USES_SURFACE, text: "passes over an [ElementalGround|Elemental Ground Surface]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEMS}SkillGemPerfectSquall`, partId: "PerfectSquallPlayer", name: "Perfect Squall", reason: USES_SURFACE, text: "Passing over [ElementalGround|Elemental Ground Surfaces]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEMS}SkillGemShockwaveTotem`, partId: "ShockwaveTotemPlayer", name: "Shockwave Totem", reason: USES_SURFACE, text: "cannot create [JaggedGround|Jagged Ground]" },
  { facts: ["CreatesGroundEffect"], decision: "no", skillId: `${GEMS}SkillGemTornado`, partId: "TornadoPlayer", name: "Tornado", reason: USES_SURFACE, text: "overlaps an [ElementalGround|Elemental Ground Surface]" },
  { facts: ["NonWeaponAttack"], decision: "yes", skillId: `${GEM}SkillGemAscendancyBleedingConcoction`, partId: "BleedingConcoctionPlayer", name: "Bleeding Concoction", reason: "You use it without a weapon, and the text says that the damage is not the damage of your unarmed attack.", text: "This damage is not based on your unarmed damage" },
  { facts: ["NonWeaponAttack"], decision: "yes", skillId: `${GEM}SkillGemAscendancyExplosiveConcoction`, partId: "ExplosiveConcoctionPlayer", name: "Explosive Concoction", reason: "You use it without a weapon, and the text says that the damage is not the damage of your unarmed attack.", text: "This damage is not based on your unarmed damage" },
  { facts: ["NonWeaponAttack"], decision: "yes", skillId: `${GEM}SkillGemAscendancyFulminatingConcoction`, partId: "FulminatingConcoctionPlayer", name: "Fulminating Concoction", reason: "You use it without a weapon, and the text says that the damage is not the damage of your unarmed attack.", text: "This damage is not based on your unarmed damage" },
  { facts: ["NonWeaponAttack"], decision: "yes", skillId: `${GEM}SkillGemAscendancyPoisonousConcoction`, partId: "AcidicConcoctionPlayer", name: "Acidic Concoction", reason: "You use it without a weapon, and the text says that the damage is not the damage of your unarmed attack.", text: "This damage is not based on your unarmed damage" },
  { facts: ["NonWeaponAttack"], decision: "yes", skillId: `${GEM}SkillGemAscendancyShatteringConcoction`, partId: "ShatteringConcoctionPlayer", name: "Shattering Concoction", reason: "You use it without a weapon, and the text says that the damage is not the damage of your unarmed attack.", text: "This damage is not based on your unarmed damage" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEMS}SkillGemCastWhenStunned`, partId: "MetaCastWhenStunnedPlayer", name: "Cast when Stunned", reason: TRIGGERS, text: "triggers socketed spells on reaching maximum" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEMS}SkillGemCastWhileChannelling`, partId: "MetaCastWhileChannellingPlayer", name: "Cast while Channelling", reason: TRIGGERS, text: "triggers socketed spells on reaching maximum" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEM}SkillGemAscendancyMirageDeadeye`, partId: "MetaMirageDeadeyePlayer", name: "Mirage Deadeye", reason: TRIGGERS, text: "will [Trigger] a Mirage" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEM}SkillGemMirageArcher`, partId: "MetaMirageArcherPlayer", name: "Projected Mirage", reason: TRIGGERS, text: "will [Trigger] a Mirage" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEM}SkillGemHandOfChayula`, partId: "HandOfChayulaPlayer", name: "Hand of Chayula", reason: TRIGGERS, text: "triggering socketed [Mark|Marks]" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEMS}SkillGemFerociousRoar`, partId: "FerociousRoarMetaPlayer", name: "Ferocious Roar", reason: TRIGGERS, text: "triggers that [Warcry]" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEMS}SkillGemShockAndAwe`, partId: "ShockAndAwePlayer", name: "Shock and Awe", reason: TRIGGERS, text: "[Trigger|Triggering] Charged Bolts" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEM}SkillGemToxicDomain`, partId: "ToxicDomainPlayer", name: "Toxic Domain", reason: TRIGGERS, text: "[Trigger] Toxic Pustule on [Hit]" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEMS}SkillGemVerisiumManifestation`, partId: "VerisiumManifestationPlayer", name: "Verisium Manifestations", reason: TRIGGERS, text: "[Trigger] Manifest Rune" },
  { facts: ["TriggersOtherSkill"], decision: "yes", skillId: `${GEM}SkillGemMountedCharge`, partId: "MountedChargePlayer", name: "Liberator's Chariot", reason: TRIGGERS, text: "are [Trigger|Triggered] while Charging" },
  { facts: ["TriggersOtherSkill"], decision: "not known", skillId: `${GEM}SkillGemElementalSiphon`, partId: "ElementalSiphonPlayer", name: "Elemental Siphon", reason: "The text says triggers without the mark of the keyword.", text: "triggers Infuse Weapon" },
  { facts: ["TriggersOtherSkill"], decision: "not known", skillId: `${GEM}SkillGemAscendancySummonWaterDjinn`, partId: "SummonWaterDjinnPlayer", name: "Navira, the Last Mirage", reason: "The text says triggers without the mark of the keyword.", text: "Triggers Navira's Calming" },
  { facts: ["TriggersOtherSkill"], decision: "not known", skillId: `${GEMS}SkillGemDetonate`, partId: "DetonatePlayer", name: "Detonate", reason: "It triggers a Trap or a Hazard. The text does not say if you then Triggered a skill.", text: "[Trigger] your placed [Trap|Traps]" },
  { facts: ["TriggersOtherSkill"], decision: "not known", skillId: `${GEMS}SkillGemIzarosPrototype`, partId: "IzarosPrototypePlayer", name: "Izaro's Prototype", reason: "It triggers a Trap or a Hazard. The text does not say if you then Triggered a skill.", text: "triggering and [Rearm|Rearming] the [Hazard|Hazards]" },
  { facts: ["TriggersOtherSkill"], decision: "no", skillId: `${GEM}SkillGemAscendancyHollowFocus`, partId: "HollowFocusPlayer", name: "Hollow Focus", reason: "It triggers an effect of the same skill.", text: "Shockwave can be triggered once every" },
  { facts: ["TriggersOtherSkill"], decision: "no", skillId: `${GEM}SkillGemTempestBell`, partId: "TempestBellPlayer", name: "Tempest Bell", reason: "It triggers an effect of the same skill.", text: "Shockwave can be triggered once every" },
  { facts: ["TriggersOtherSkill"], decision: "no", skillId: `${GEM}SkillGemFragmentationRounds`, partId: "FragmentationRoundsPlayer", name: "Fragmentation Rounds", reason: "It triggers an effect of the same skill.", text: "to trigger a secondary explosion" },
  { facts: ["TriggersOtherSkill"], decision: "no", skillId: `${GEMS}SkillGemReap`, partId: "ReapPlayer", name: "Reap", reason: "It cannot be triggered.", text: "Cannot be [Trigger|Triggered]" },
  { facts: ["TriggersOtherSkill"], decision: "no", skillId: `${GEMS}SkillGemWhispersOfTheDamned`, partId: "WhispersOfTheDamnedPlayer", name: "Whispers of the Damned", reason: "It Empowers Attacks that you use or trigger.", text: "subsequent [Attack|Attacks] you use or [Trigger]" },
  { facts: ["GeneratesEnergy"], decision: "yes", skillId: `${GEMS}SkillGemCastWhenDamageTaken`, partId: "MetaCastWhenDamageTakenPlayer", name: "Cast when Damage Taken", reason: "The skill gains Energy.", text: "While active, gains [Energy|Energy]" },
  { facts: ["GeneratesEnergy"], decision: "yes", skillId: `${GEMS}SkillGemCastWhenStunned`, partId: "MetaCastWhenStunnedPlayer", name: "Cast when Stunned", reason: "The skill gains Energy.", text: "While active, gains [Energy|Energy]" },
  { facts: ["GeneratesEnergy"], decision: "yes", skillId: `${GEMS}SkillGemCastWhileChannelling`, partId: "MetaCastWhileChannellingPlayer", name: "Cast while Channelling", reason: "The skill gains Energy.", text: "While active, gains [Energy|Energy]" },
  { facts: ["TriggersOtherSkill"], decision: "not known", skillId: `${GEM}SkillGemHydra`, partId: "HydraPlayer", name: "Hydra Familiar", reason: "It has only the tag Trigger. The text says cast.", text: "regularly cast socketed [Projectile] [Spell|Spells]" },
  { facts: ["GeneratesEnergy"], decision: "no", skillId: `${GEMS}SkillGemMidnightStar`, partId: "MidnightStarPlayer", name: "Midnight Zenith", reason: "It cannot give Energy.", text: "cannot cause [Meta] Skills to generate [Energy]" },
  // Y1: the texts "Modifiers to X apply to Y". "no": the types of the skill already give the answer, and no line of the tree needs the text.
  { facts: ["applies:Projectile Speed"], decision: "yes", skillId: `${GEMS}SkillGemRainOfArrows`, partId: "RainOfArrowsPlayer", name: "Rain of Arrows", reason: APPLIES, text: "Modifiers to [Projectile] speed apply to arrow landing frequency" },
  { facts: ["applies:Projectile Speed"], decision: "yes", skillId: `${GEMS}SkillGemShieldThrowParryDash`, partId: "ShieldThrowPlayer", name: "Shield Throw", reason: APPLIES, text: "Modifiers to [Projectile] Speed inversely apply to total Skill flight time" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEM}SkillGemFreezingSalvo`, partId: "FreezingSalvoPlayer", name: "Freezing Salvo", reason: APPLIES, text: "Modifiers to number of Projectiles instead apply to the number of times this skill [Repeat|Repeats]" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEM}SkillGemGravenStakes`, partId: "GravenStakesPlayer", name: "Graven Stakes", reason: APPLIES, of: ["Projectile"], text: "Modifiers to number of [Projectile|Projectiles] instead apply to the number of [Impale|Impales] inflicted" },
  { facts: ["applies:the number of Projectiles"], decision: "no", skillId: `${GEM}SkillGemSpearOfSolaris`, partId: "SpearOfSolarisPlayer", name: "Spear of Solaris", reason: "The text says that they do not apply.", text: "Modifiers to number of [Projectile|Projectiles] fired do not apply to this skill" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemArohonguiBloodMoon`, partId: "ArohonguiBloodMoonPlayer", name: "Arohongui's Bloodmoon", reason: APPLIES, text: "Modifiers to number of [Projectile|Projectiles] instead apply to number of [GainsStages|Stage] accumulated" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemCoilingBolts`, partId: "CoilingBoltsPlayer", name: "Coiling Bolts", reason: APPLIES, text: "Modifiers to number of Projectiles instead apply to the number of targets Projectile [Split|Splits] towards" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemCrushingEarth`, partId: "CrushingEarthPlayer", name: "Crushing Earth", reason: APPLIES, text: "Modifiers to number of [Projectile|Projectiles] instead apply to maximum [GainsStages|Stages]" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemEmberFusillade`, partId: "EmberFusilladePlayer", name: "Ember Fusillade", reason: APPLIES, of: ["Projectile"], text: "Modifiers to number of [Projectile|Projectiles] instead apply to number of Embers accumulated" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemGlacialClash`, partId: "NightfallSoaringMidnightPlayer", name: "Soaring Midnight", reason: APPLIES, text: "Modifiers to number of [Projectile|Projectiles] instead apply to number of targets [Pierce|Pierced]" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemLightningSpear`, partId: "LightningSpearPlayer", name: "Lightning Spear", reason: APPLIES, of: ["Spear"], text: "Modifiers to the number of [Projectile|Projectiles] fired only affect the maximum number of lightning bolt [Projectile|Projectiles]" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemRipwireBallista`, partId: "ArtilleryBallistaProjectilePlayer", name: "Artillery Ballista", reason: APPLIES, text: "Modifiers to number of [Projectile|Projectiles] fired instead apply to number of [Hit|Hits] per salvo" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemScatteringCalamity`, partId: "ScatteringCalamityPlayer", name: "His Scattering Calamity", reason: APPLIES, of: ["Projectile"], text: "Modifiers to number of [Projectile|Projectiles] instead apply to number of Wellsprites accumulated" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemSeethingMetal`, partId: "SeethingMetalReservationPlayer", name: "Seething Metal", reason: APPLIES, text: "Modifiers to the number of [Projectile|Projectiles] instead grant 50% [Surpassing] chance to gain an additional Floating Sword" },
  { facts: ["applies:the number of Projectiles"], decision: "yes", skillId: `${GEMS}SkillGemShardOfWinter`, partId: "ShardOfWinterPlayer", name: "Shard of Winter", reason: APPLIES, text: "Modifiers to number of [Projectile|Projectiles] instead apply to number of [GainsStages|Stage] accumulated" },
  { facts: ["applies:Projectile Damage"], decision: "yes", skillId: `${GEM}SkillGemBlazingVortex`, partId: "BlazingVortexPlayer", name: "Blazing Vortex", reason: APPLIES, of: ["Tornado"], text: "Modifiers to [Projectile] Damage apply to this Skill's Damage Over Time effect" },
  { facts: ["applies:Projectile Damage"], decision: "yes", skillId: `${GEM}SkillGemTornadoShot`, partId: "TornadoShotPlayer", name: "Tornado Shot", reason: APPLIES, of: ["Tornado"], text: "Modifiers to [Projectile] Damage apply to this Skill's Damage Over Time effect" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemArcaneParry`, partId: "ArcaneParryPlayer", name: "Arcane Parry", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Imbuement rate" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemAscendancyAlignFate`, partId: "AlignFatePlayer", name: "Align Fate", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Visage appearance frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemAscendancyCorpseBeetles`, partId: "CorpseBeetlesPlayer", name: "Kelari's Malediction", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to [Corpse] [Consume|Consumption] frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemAscendancyCovenantOfGhorr`, partId: "CovenantOfGhorrPlayer", name: "Covenant of Ghorr", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Swarm spawn frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemAscendancyHollowFocus`, partId: "HollowFocusPlayer", name: "Hollow Focus", reason: APPLIES, of: ["Bells"], text: "Modifiers to Cooldown Recovery Rate also apply to bell appearance frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemAscendancyQueensProcession`, partId: "QueensProcessionReservationPlayer", name: "Queen's Procession", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate apply to [Hit] frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemBeetleSwarm`, partId: "BeetleSwarmPlayer", name: "Beetle Swarm", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Beetle summoning and [Corpse] Consumption frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemIdleHands`, partId: "IdleHandsPlayer", name: "Idle Hands", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Puppet frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemMagmaBarrier`, partId: "MagmaBarrierPlayer", name: "Magma Barrier", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Imbuement rate" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemRavenousSwarm`, partId: "RavenousSwarmPlayer", name: "Ravenous Swarm", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Swarm spawning frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEM}SkillGemTimeOfNeed`, partId: "TimeOfNeedPlayer", name: "Time of Need", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Blessing frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemCulturalBannerKalguur`, partId: "CulturalBannerKalguurPlayer", name: "Kalguuran Standard", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Runemark frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemCulturalBannerKarui`, partId: "CulturalBannerKaruiPlayer", name: "Karui Standard", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to [Earthen] Protrusion frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemCulturalBannerMaraketh`, partId: "CulturalBannerMarakethPlayer", name: "Maraketh Standard", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to [Whirlwind] creation and stage gain frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemCulturalBannerVaal`, partId: "CulturalBannerVaalPlayer", name: "Vaal Standard", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to [BloodGround|Blood Field] frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemGhostDance`, partId: "GhostDancePlayer", name: "Ghost Dance", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Ghost Shroud gain frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemIzarosPrototype`, partId: "IzarosPrototypePulsePlayer", name: "Izaro's Prototype", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Pulse frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemMirrorOfRefraction`, partId: "MirrorOfRefractionPlayer", name: "Mirror of Refraction", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to Mirror appearance frequency" },
  { facts: ["applies:Cooldown Recovery Rate"], decision: "yes", skillId: `${GEMS}SkillGemSeethingMetal`, partId: "SeethingMetalReservationPlayer", name: "Seething Metal", reason: APPLIES, text: "Modifiers to Cooldown Recovery Rate also apply to [BuriedBlade|Buried Blade] Liquefying frequency" },
  { facts: ["applies:the number of Curses"], decision: "yes", skillId: `${GEMS}SkillGemChayulasGrasp`, partId: "ChayulasGraspPlayer", name: "Chayula's Grasp", reason: APPLIES, of: ["Hands"], text: "Modifiers to number of Additional [Curse|Curses] also apply to maximum number of Breach Hands" },
  { facts: ["applies:damage with Warcries"], decision: "yes", skillId: `${GEM}SkillGemFortifyingCry`, partId: "FortifyingCryShockwavePlayer", name: "Fortifying Cry", reason: APPLIES, text: "Modifiers to Damage with [Warcry|Warcries] affect this Skill" },
  { facts: ["applies:Shade damage"], decision: "yes", skillId: `${GEM}SkillGemAscendancyVoidIllusion`, partId: "ExplodeVoidIllusionPlayer", name: "Void Illusion", reason: APPLIES, text: "Modifiers to [Shade] damage apply to this Skill's damage" },
  { facts: ["applies:Shade damage"], decision: "yes", skillId: `${GEM}SkillGemShadowIllusion`, partId: "ExplodeShadowIllusionPlayer", name: "Shadow Illusion", reason: APPLIES, text: "Modifiers to [Shade] damage apply to this Skill's damage" },
  { facts: ["applies:Totem Life"], decision: "yes", skillId: `${GEM}SkillGemAscendancyAncestralSpirits`, partId: "AncestralSpiritsPlayer", name: "Ancestral Spirits", reason: APPLIES, text: "Modifiers to [Totem] Life also affects [Minion|Minions] from this Skill" },
  { facts: ["applies:Thorns damage"], decision: "yes", skillId: `${GEMS}SkillGemBriarpatch`, partId: "BriarpatchPlayer", name: "Briarpatch", reason: APPLIES, text: "Modifiers to [Thorns] damage apply to this Skill's [Spell] damage" },
  { facts: ["applies:Thorns damage"], decision: "yes", skillId: `${GEMS}SkillGemTrailOfCaltrops`, partId: "TriggeredTrailOfCaltropsPlayer", name: "Trail of Caltrops", reason: APPLIES, text: "Increases and reductions to [Thorns] Damage apply to [Hit|Hit Damage] with this skill" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemArcticCyclone`, partId: "ArcticCyclonePlayer", name: "Arctic Cyclone", reason: TYPE_SAYS_IT, text: "modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemBearFuryOfTheMountain`, partId: "BearFuryOfTheMountainPlayer", name: "Fury of the Mountain", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemCyclone`, partId: "CyclonePlayer", name: "Cyclone", reason: TYPE_SAYS_IT, of: ["main"], text: "modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemDetonatingArrow`, partId: "DetonatingArrowPlayer", name: "Detonating Arrow", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemGatheringStorm`, partId: "GatheringStormPlayer", name: "Gathering Storm", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemOilBarrage`, partId: "OilBarragePlayer", name: "Oil Barrage", reason: TYPE_SAYS_IT, of: ["Base"], text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemPerfectStrike`, partId: "PerfectStrikePlayer", name: "Perfect Strike", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemResonatingShield`, partId: "ResonatingShieldPlayer", name: "Resonating Shield", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemSnipe`, partId: "SnipePlayer", name: "Snipe", reason: TYPE_SAYS_IT, of: ["Arrow"], text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEM}SkillGemStormhunt`, partId: "StormhuntPlayer", name: "Stormhunt", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemBladePlunge`, partId: "BladePlungePlayer", name: "Blade Plunge", reason: TYPE_SAYS_IT, of: ["main"], text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemBladeVortex`, partId: "BladeVortexPlayer", name: "Blade Vortex", reason: TYPE_SAYS_IT, of: ["Extraction"], text: "modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemMaligarosPerfection`, partId: "MaligarosPerfectionPlayer", name: "Maligaro's Extraction", reason: TYPE_SAYS_IT, of: ["Extraction"], text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemPerfectSquall`, partId: "PerfectSquallPlayer", name: "Perfect Squall", reason: TYPE_SAYS_IT, of: ["Arrow"], text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemShieldCharge`, partId: "ShieldChargePlayer", name: "Shield Charge", reason: TYPE_SAYS_IT, text: "Modifiers to [Attack] speed also affect this Skill's cost" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemSiegeOfSands`, partId: "SiegeOfSandsPlayer", name: "Siege of Sands", reason: TYPE_SAYS_IT, text: "Modifiers to Attack Speed also apply to Stage gain frequency" },
  { facts: ["applies:Attack Speed"], decision: "no", skillId: `${GEMS}SkillGemSiegeOfTime`, partId: "SiegeOfTimePlayer", name: "Siege of Time", reason: TYPE_SAYS_IT, text: "Modifiers to Attack Speed also apply to Stage gain frequency" },
  { facts: ["applies:Cast Speed"], decision: "no", skillId: `${GEM}SkillGemBonestorm`, partId: "BonestormPlayer", name: "Bonestorm", reason: TYPE_SAYS_IT, text: "Modifiers to cast speed also affect this skill's cost" },
  { facts: ["applies:Cast Speed"], decision: "no", skillId: `${GEM}SkillGemThrashingVines`, partId: "ThrashingVinesPlayer", name: "Thrashing Vines", reason: TYPE_SAYS_IT, text: "Modifiers to Cast Speed also apply to per-target vine facing interval" },
  { facts: ["applies:Cast Speed"], decision: "no", skillId: `${GEMS}SkillGemFlameblast`, partId: "FlameblastPlayer", name: "Flameblast", reason: TYPE_SAYS_IT, text: "Modifiers to cast speed also affect this skill's cost" },
  { facts: ["applies:Cast Speed"], decision: "no", skillId: `${GEMS}SkillGemVolcano`, partId: "VolcanoPlayer", name: "Volcano", reason: TYPE_SAYS_IT, of: ["Eruption"], text: "Modifiers to cast speed also affect this skill's cost" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEM}SkillGemProfaneRitual`, partId: "ProfaneRitualPlayer", name: "Profane Ritual", reason: TYPE_SAYS_IT, text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemBitterDead`, partId: "BitterDeadPlayer", name: "Bitter Dead", reason: TYPE_SAYS_IT, of: ["Rune"], text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemContagion`, partId: "ContagionPlayer", name: "Contagion", reason: TYPE_SAYS_IT, text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemEssenceDrain`, partId: "EssenceDrainPlayer", name: "Essence Drain", reason: TYPE_SAYS_IT, of: ["Damage over Time"], text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemFungalTerrain`, partId: "FungalTerrainPlayer", name: "Fungal Terrain", reason: TYPE_SAYS_IT, of: ["Explosion"], text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemSoulExtraction`, partId: "SoulExtractionPlayer", name: "Soul Extraction", reason: TYPE_SAYS_IT, text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemSoulrend`, partId: "SoulrendPlayer", name: "Soulrend", reason: TYPE_SAYS_IT, of: ["Damage over Time"], text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Spell Damage"], decision: "no", skillId: `${GEMS}SkillGemTornado`, partId: "TornadoPlayer", name: "Tornado", reason: TYPE_SAYS_IT, text: "Modifiers to [Spell] Damage apply to [Debuff]'s Damage over Time" },
  { facts: ["applies:Skill Effect Duration"], decision: "no", skillId: `${GEM}SkillGemPoisonBurstArrow`, partId: "PoisonBurstArrowPlayer", name: "Poisonburst Arrow", reason: TYPE_SAYS_IT, of: ["Poison Burst"], text: "Modifiers to Skill Effect Duration" },
  { facts: ["applies:the number of Impales"], decision: "no", skillId: `${GEMS}SkillGemBladeVortex`, partId: "BladeVortexPlayer", name: "Blade Vortex", reason: TYPE_SAYS_IT, of: ["Extraction"], text: "Modifiers to number of [Impale|Impales] Extracted also apply to number of [Impale|Impales] removed from [Corpse|Corpses]" },
  { facts: ["applies:Light Radius"], decision: "no", skillId: `${GEMS}SkillGemRadiance`, partId: "RadiancePlayer", name: "Radiance", reason: TYPE_SAYS_IT, text: "Increases and Reductions to [LightRadius|Light Radius] also apply to Radiance Area of Effect" },
  { facts: ["applies:Squire Life"], decision: "no", skillId: `${GEMS}SkillGemAscendancySquireCompanion`, partId: "SquireCompanionPlayer", name: "Summon Squire", reason: TYPE_SAYS_IT, text: "Increases and Reductions to Squire's maximum Life instead apply to [Toughness]" },
  // The number of Projectiles that no line can change.
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEM}SkillGemClusterGrenade`, partId: "ClusterGrenadePlayer", name: "Cluster Grenade", reason: SECOND_PART, of: ["Mini Grenades"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEM}SkillGemFireball`, partId: "FireballPlayer", name: "Fireball", reason: SECOND_PART, of: ["Firebolts"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEM}SkillGemFrostDarts`, partId: "FrostDartsPlayer", name: "Frost Darts", reason: SECOND_PART, of: ["Ice Chunk"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEM}SkillGemIceShot`, partId: "IceShotPlayer", name: "Ice Shot", reason: SECOND_PART, of: ["Shards"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEM}SkillGemMoltenBlast`, partId: "MoltenBlastPlayer", name: "Molten Blast", reason: SECOND_PART, of: ["Shrapnel"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEMS}SkillGemPerfectSquall`, partId: "PerfectSquallPlayer", name: "Perfect Squall", reason: SECOND_PART, of: ["Large Squall"], text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "yes", skillId: `${GEMS}SkillGemShieldThrowParryDash`, partId: "ShieldThrowPlayer", name: "Shield Throw", reason: NO_CHANGE, text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "not known", skillId: `${GEM}SkillGemSiegeCascade`, partId: "SiegeCascadePlayer", name: "Siege Cascade", reason: "Only the name of a type says it.", text: "fires an enemy-seeking payload" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "not known", skillId: `${GEMS}SkillGemEscapeShot`, partId: "EscapeShotIceFragmentPlayer", name: "Escape Shot", reason: "The text is about the arrow. No text says if changes apply to the Ice Fragments.", text: "Number of [Projectile|Projectiles] cannot be modified" },
  { facts: ["ProjectilesNumberModifiersNotApplied"], decision: "no", skillId: `${GEMS}SkillGemSeethingMetal`, partId: "SeethingMetalReservationPlayer", name: "Seething Metal", reason: "The text gives the changes a different use.", text: "Modifiers to the number of [Projectile|Projectiles] instead grant" },
  // Y2: the skills with a type or a text about Projectiles, and without the type Projectile.
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemBlazingVortex`, partId: "BlazingVortexPlayer", name: "Blazing Vortex", reason: NO_PROJECTILE_TYPE, text: "spit out a ring of copied [Projectile|Projectiles]" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemHailstormRounds`, partId: "HailstormRoundsPlayer", name: "Hailstorm Rounds", reason: NO_PROJECTILE_TYPE, text: "Fire all loaded bolts into the sky" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemLightningRod`, partId: "LightningRodPlayer", name: "Lightning Rod", reason: NO_PROJECTILE_TYPE, text: "Fire an arrow that drops from above" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemSiegeCascade`, partId: "SiegeCascadePlayer", name: "Siege Cascade", reason: NO_PROJECTILE_TYPE, text: "fires an enemy-seeking payload" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemStormblastBolts`, partId: "StormblastBoltsPlayer", name: "Stormblast Bolts", reason: NO_PROJECTILE_TYPE, text: "fires charged bolts" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemTornadoShot`, partId: "TornadoShotPlayer", name: "Tornado Shot", reason: NO_PROJECTILE_TYPE, text: "spit out a ring of copied [Projectile|Projectiles]" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemVineArrow`, partId: "VineArrowPlayer", name: "Vine Arrow", reason: NO_PROJECTILE_TYPE, text: "Fire an arrow into the air" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEMS}SkillGemRainOfArrows`, partId: "RainOfArrowsPlayer", name: "Rain of Arrows", reason: NO_PROJECTILE_TYPE, text: "Modifiers to [Projectile] speed" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEMS}SkillGemRainOfSteel`, partId: "RainOfSteelPlayer", name: "Rain of Steel", reason: NO_PROJECTILE_TYPE, text: "[Projectile|Projectiles] which [Trigger] Buried Blade" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEMS}SkillGemRipwireBallista`, partId: "ArtilleryBallistaProjectilePlayer", name: "Artillery Ballista", reason: NO_PROJECTILE_TYPE, text: "number of [Projectile|Projectiles] fired" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandFireDjinnFlameRunes`, partId: "CommandFireDjinnFireRunesPlayer", name: "Ruzhan's Gambit", reason: "Only a tag of the skill names Projectiles.", text: "" },
  { facts: ["Projectile"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandFireDjinnMassFusillade`, partId: "CommandFireDjinnMassFusillade", name: "Ruzhan's Fury", reason: "Only a tag of the skill names Projectiles.", text: "" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemAscendancyInfuseWeapon`, partId: "AmazonTriggerElementalSurgePlayer", name: "Elemental Surge", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks] with that weapon" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemAscendancyMirageDeadeye`, partId: "MetaMirageDeadeyePlayer", name: "Mirage Deadeye", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack] will [Trigger] a Mirage that" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemChaoticInfusion`, partId: "ChaosSpearTriggerChaosSurgePlayer", name: "Chaotic Surge", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks] with that weapon" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemGeminiSurge`, partId: "GeminiSurgePlayer", name: "Gemini Surge", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks] with that weapon" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemHydra`, partId: "HydraPlayer", name: "Hydra Familiar", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Spell|Spells] at nearby" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemMirageArcher`, partId: "MetaMirageArcherPlayer", name: "Projected Mirage", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks] for a short duration," },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemPrimalBounty`, partId: "PrimalBountyPlayer", name: "Primal Bounty", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] Skill you use, causing it to create" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemRagingSpirits`, partId: "RagingSpiritsPlayer", name: "Raging Spirits", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile|Projectiles] from [Fire] [Spell|Spells]" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemToxicDomain`, partId: "ToxicDomainPlayer", name: "Toxic Domain", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks] [Trigger] Toxic" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemBarrage`, partId: "BarragePlayer", name: "Barrage", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Spear|Spear] [Attack|Attack] to" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemFlameWall`, partId: "FlameWallPlayer", name: "Flame Wall", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile|Projectiles] fired through the wall by" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemIceNova`, partId: "IceNovaPlayer", name: "Ice Nova", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] will cause it to originate from the" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemLightningWarp`, partId: "LightningWarpPlayer", name: "Lightning Warp", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile|Projectiles]" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemMirrorOfRefraction`, partId: "MirrorOfRefractionPlayer", name: "Mirror of Refraction", reason: "The text is about the Projectiles of a different skill.", text: "[Spell] [Projectile] causes it to shatter" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemRainOfBlades`, partId: "RainOfBladesPlayer", name: "Rain of Blades", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Attack|Attacks]" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemSpiritsOfSolerai`, partId: "SpiritsOfSoleraiPlayer", name: "Spirits of Solerai", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile] [Spell|Spells] summon a Spirit on" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemTempestOfTheMutewind`, partId: "MutewindTempestPlayer", name: "Tempest of the Snowy Peaks", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile|Projectiles] cannot be copied" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemVoltaicBarrier`, partId: "VoltaicBarrierPlayer", name: "Voltaic Barrier", reason: "The text is about the Projectiles of a different skill.", text: "[Projectile|Projectiles] you fire through the wall" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemParry`, partId: "ParryPlayer", name: "Parry", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemParryDagger`, partId: "ParryDaggerPlayer", name: "Parry", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemParryQuarterstaff`, partId: "ParryQuarterstaffPlayer", name: "Parry", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemParrySword`, partId: "ParrySwordPlayer", name: "Parry", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemParrySwordTwoHand`, partId: "ParrySwordTwoHandPlayer", name: "Parry", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEM}SkillGemRedirection`, partId: "RedirectionPlayer", name: "Redirection", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies within 1" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemDuplicity`, partId: "DuplicityPlayer", name: "Duplicity", reason: "The text is about the Projectiles of enemies.", text: "[Projectile] [Hit|Damage] from enemies within 3" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemDisengage`, partId: "DisengagePlayer", name: "Disengage", reason: "The text is about the Projectiles of enemies.", text: "[Projectile|Projectiles] to miss you" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemSkeletalArsonist`, partId: "SummonSkeletalArsonistsPlayer", name: "Skeletal Arsonist", reason: "The Minions of the skill make the Projectiles.", text: "bomb-throwing" },
  { facts: ["Projectile"], decision: "no", skillId: `${GEMS}SkillGemVerisiumManifestation`, partId: "TriggeredManifestRunePlayer", name: "Verisium Manifestations", reason: "The Minions of the skill make the Projectiles.", text: "launches [Projectile] [Attack|Attacks]" },
  // Z1: the speed of the skill does not change, or movement speed changes it.
  { facts: ["fixed speed"], decision: "yes", skillId: `${GEMS}SkillGemPerfectDraw`, partId: "PerfectDrawPlayer", name: "Perfect Draw", reason: NO_CHANGE, text: "This Skill's [Attack] Speed cannot be modified" },
  { facts: ["applies:increases to Attack Speed"], decision: "yes", skillId: `${GEMS}SkillGemPerfectDraw`, partId: "PerfectDrawPlayer", name: "Perfect Draw", reason: "The text gives only increases a different use, and only for the Perfect Dash.", of: ["Perfect Dash"], text: "Increases to [Attack] Speed apply to [CriticalDamageBonus|Critical Damage Bonus]" },
  { facts: ["fixed speed"], decision: "yes", skillId: `${GEMS}SkillGemSuperchargedSlam`, partId: "SuperchargedSlamPlayer", name: "Supercharged Slam", reason: NO_CHANGE, text: "is not affected by your weapon's attack speed and cannot be modified" },
  { facts: ["fixed speed"], decision: "yes", skillId: `${GEM}SkillGemAscendancyTemporalRift`, partId: "TemporalRiftPlayer", name: "Temporal Rift", reason: NO_CHANGE, text: "This Spell's Cast Speed cannot be modified" },
  { facts: ["fixed speed"], decision: "yes", skillId: `${GEM}SkillGemDancingMirages`, partId: "DancingMiragesPlayer", name: "Dancing Mirages", reason: NO_CHANGE, text: "This Spell's Cast Speed cannot be modified" },
  { facts: ["movement speed"], decision: "yes", skillId: `${GEM}SkillGemStampede`, partId: "StampedePlayer", name: "Stampede", reason: MOVES, text: "The speed of this Skill is affected by movement speed instead of [Attack] speed" },
  { facts: ["movement speed"], decision: "yes", skillId: `${GEM}SkillGemMountedCharge`, partId: "MountedChargePlayer", name: "Liberator's Chariot", reason: MOVES, text: "The speed of this Skill is affected by movement speed instead of [Attack] speed" },
  { facts: ["movement speed"], decision: "not known", skillId: `${GEMS}SkillGemShieldCharge`, partId: "ShieldChargePlayer", name: "Shield Charge", reason: "The text is only about the run speed. No text says if Attack Speed changes the hit.", text: "Run speed is affected by movement speed modifiers instead of [Attack] speed modifiers" },
  { facts: ["movement speed"], decision: "not known", skillId: `${GEMS}SkillGemBearRampage`, partId: "BearRampagePlayer", name: "Rampage", reason: "The text is only about the run speed. No text says if Attack Speed changes the Slams.", text: "Run speed is affected by movement speed modifiers instead of [Attack] speed modifiers" },
  // Z2: the damage of the skill has no number in the data, or the text says that it is unscalable.
  { facts: ["damage"], decision: "yes", skillId: `${GEMS}SkillGemBriarpatch`, partId: "BriarpatchPlayer", name: "Briarpatch", reason: "The Thorny Ground deals the damage.", text: "that deals [Spell] damage to moving enemies" },
  { facts: ["deals:Physical"], decision: "not known", skillId: `${GEMS}SkillGemBriarpatch`, partId: "BriarpatchPlayer", name: "Briarpatch", reason: "The patch uses stored Physical damage. The text does not say which type the patch deals.", text: "a portion of the [Physical] [Attack] damage you deal is stored" },
  { facts: ["damage", "deals:Cold"], decision: "yes", skillId: `${GEMS}SkillGemDarkTempest`, partId: "DarkTempestPlayer", name: "His Dark Horizon", reason: "The death-wave deals the damage.", of: ["Explosion"], text: "[Cold] Damage" },
  { facts: ["Hit"], decision: "not known", skillId: `${GEMS}SkillGemDarkTempest`, partId: "DarkTempestPlayer", name: "His Dark Horizon", reason: "The skill does not have the type Hit. The text says only that the Chilled Ground does not Hit.", of: ["Chilled Ground"], text: "Does not [Hit], but [Chill|Chills] targets" },
  { facts: ["damage", "deals:Physical", "unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemTriggeredBloodMoonCrystal`, partId: "TriggeredBloodMoonCrystalPlayer", name: "Bloodmoon Crystals", reason: UNSCALABLE, text: "Deals unscalable [Physical] Damage equal to" },
  { facts: ["damage", "deals:Physical", "unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemUniqueAtziriHerald`, partId: "UniqueAtziriHeraldPlayer", name: "Herald of the Royal Queen", reason: UNSCALABLE, of: ["Explosion"], text: "as unscalable [Physical] [Attack] Damage" },
  { facts: ["damage", "deals:Physical", "unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemPlagueBearer`, partId: "PlagueBearerNovaPlayer", name: "Plague Bearer", reason: UNSCALABLE, text: "Deals unscalable [Physical] damage equal to the stored [Poison]" },
  { facts: ["damage", "deals:Physical"], decision: "yes", skillId: `${GEMS}SkillGemSerpentBearer`, partId: "SerpentBearerNovaPlayer", name: "Serpent Bearer", reason: "The text names the type of the damage.", text: "Deals [Physical] damage equal to the stored Venom" },
  { facts: ["unscalable damage"], decision: "not known", skillId: `${GEMS}SkillGemSerpentBearer`, partId: "SerpentBearerNovaPlayer", name: "Serpent Bearer", reason: STORED, text: "Deals [Physical] damage equal to the stored Venom" },
  { facts: ["damage", "deals:Physical"], decision: "not known", skillId: `${GEM}SkillGemIronWard`, partId: "IronWardNovaPlayer", name: "Iron Ward", reason: STORED, text: "releases the stored damage as a nova of spikes" },
  { facts: ["damage"], decision: "not known", skillId: `${GEMS}SkillGemSeethingMetal`, partId: "SeethingMetalProjectilePlayer", name: "Seething Metal", reason: "The swords do not have the type Hit. No text says which damage they deal.", text: "fires the accumulated swords at targets in front of you" },
  { facts: ["damage"], decision: "not known", skillId: `${GEMS}SkillGemRunicTempering`, partId: "RunicTemperingPlayer", name: "Runic Tempering", reason: "The backlash deals your Thorns damage. No text says if general changes to your damage apply.", text: "dealing your [Thorns] damage in an area around your attacker" },
  { facts: ["damage"], decision: "no", skillId: `${GEM}SkillGemHeartOfIce`, partId: "HeartOfIcePlayer", name: "Heart of Ice", reason: "The skill deals no damage. The number is only for the Chill.", text: "as though dealing" },
  { facts: ["damage"], decision: "no", skillId: `${GEMS}SkillGemSummonMercenaryCompanion`, partId: "UnloadAmmoPlayer", name: "Summon Companion", reason: "The part only Reloads the Crossbow. The Companion deals the damage.", text: "Clear your active Bolt and [Reload] any ammunition" },
  { facts: ["damage"], decision: "no", skillId: `${GEM}SkillGemDetonateMinion`, partId: "DestructiveLinkSkeletonBombadierMinion", name: "Detonate Minion", reason: "The types already say \"not known\". The Life of the Minion gives the damage.", text: "maximum Life" },
  { facts: ["damage"], decision: "no", skillId: `${GEM}SkillGemFulmination`, partId: "FulminationPlayer", name: "Fulmination", reason: "The types already say \"not known\". A different skill makes the additional hits.", text: "that Skill also [Hit|Hits] other" },
  { facts: ["damage"], decision: "no", skillId: `${GEM}SkillGemHeraldOfChayula`, partId: "HeraldOfChayulaPlayer", name: "Herald of Chayula", reason: "The types already say \"not known\". The number of the damage is for each Decay.", of: ["Explosion"], text: "[Chaos] damage per [Decay]" },
  { facts: ["unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemLeechBearer`, partId: "LeechBearerActivePlayer", name: "Blood Reservoir", reason: UNSCALABLE, text: "Blood Expulsion deals unscalable [Physical] damage per second equal to the stored blood" },
  { facts: ["unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemHisWinnowingFlame`, partId: "TriggeredHisWinnowingFlamePillarPlayer", name: "His Winnowing Flame", reason: "The text is only about the pillars. The scythe has no such text.", text: "Grisly Pyres deal unscalable [Fire] damage" },
  { facts: ["unscalable damage"], decision: "yes", skillId: `${GEMS}SkillGemHeraldOfAsh`, partId: "HeraldOfAshPlayer", name: "Herald of Ash", reason: UNSCALABLE, of: ["Explosion"], text: "damage as unscalable [Fire] damage" },
  { facts: ["unscalable damage"], decision: "yes", skillId: `${GEMS}UniqueSkillGemHeraldOfAsh`, partId: "UniqueHeraldOfAshPlayer", name: "Herald of Ash", reason: UNSCALABLE, of: ["Explosion"], text: "damage as unscalable [Fire] damage" },
  { facts: ["unscalable damage"], decision: "no", skillId: `${GEM}SkillGemHeraldOfBlood`, partId: "HeraldOfBloodPlayer", name: "Herald of Blood", reason: ADDED_UNSCALABLE, of: ["Explosion"], text: "as unscalable [Physical] [Attack] Damage" },
  { facts: ["unscalable damage"], decision: "no", skillId: `${GEMS}SkillGemHarbingerOfMadness`, partId: "HarbingerOfMadnessPlayer", name: "Harbinger of Madness", reason: ADDED_UNSCALABLE, text: "of that enemy's Life as added unscalable [Physical] damage" },
  { facts: ["unscalable damage"], decision: "no", skillId: `${GEM}SkillGemExplosiveShot`, partId: "ExplosiveShotPlayer", name: "Explosive Shot", reason: SECOND_PART, of: ["Secondary Explosion"], text: "as unscalable [Fire] damage" },
  { facts: ["unscalable damage"], decision: "no", skillId: `${GEM}SkillGemOilBarrage`, partId: "OilBarragePlayer", name: "Oil Barrage", reason: SECOND_PART, of: ["Oil Ground"], text: "as unscalable [Hit|Damage] to the [Ignite]" },
  { facts: ["unscalable damage"], decision: "no", skillId: `${GEM}SkillGemOilGrenade`, partId: "OilGrenadePlayer", name: "Oil Grenade", reason: SECOND_PART, of: ["Oil Ground"], text: "as unscalable [Hit|Damage] to the [Ignite]" },
  // Y3: a text gives a Limit, and the type Limit is missing.
  { facts: ["Limit"], decision: "yes", skillId: `${GEM}SkillGemBearFuryOfTheMountain`, partId: "BearFuryOfTheMountainPlayer", name: "Fury of the Mountain", reason: "The text gives a Limit of the skill.", text: "[Limit] 12 Fissures" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemMoltenCrash`, partId: "MoltenCrashPlayer", name: "Molten Crash", reason: "The text gives a Limit of the skill.", text: "[Limit] 8 Fissures" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemStarbornOnslaught`, partId: "StarbornOnslaughtPlayer", name: "Starborn Onslaught", reason: "The text gives a Limit of the skill.", text: "[Limit] 8 Fissures" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemDominate`, partId: "SummonDominatedSpectrePlayer", name: "Dominate", reason: "The text gives a Limit of the skill.", text: "[Limit] 12 Dominated [Minion|Minions]" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemSkyfall`, partId: "SkyfallPlayer", name: "Skyfall", reason: "The text gives a Limit of the skill.", text: "[Limit] 12 [TemporaryMinion|Temporary Minions]" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemVerisiumManifestation`, partId: "TriggeredManifestRunePlayer", name: "Verisium Manifestations", reason: "The text gives a Limit of the skill.", text: "[Limit] 10 Summoned Verisium Manifestations" },
  { facts: ["Limit"], decision: "yes", skillId: `${GEMS}SkillGemWardboundMinions`, partId: "WardboundMinionsPlayer", name: "Wardbound Minions", reason: "The text gives a Limit of the skill.", text: "[Limit] 15 Summoned Wardbound [Minion|Minions]" },
  { facts: ["Limit"], decision: "no", skillId: `${GEMS}SkillGemContingencyPlan`, partId: "ContingencyPlanPlayer", name: "Contingency Plan", reason: "The text is about the Limit of a different skill.", text: "to [Trap] [Limit] during" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEM}SkillGemIceShards`, partId: "IceShardsPlayer", name: "Ice Shards", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum 16 active shards" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEM}SkillGemLightningRod`, partId: "LightningRodPlayer", name: "Lightning Rod", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum 10 active Arrows" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEM}SkillGemShockchainArrow`, partId: "ShockchainArrowPlayer", name: "Shockchain Arrow", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum 10 active Arrows" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEM}SkillGemStormblastBolts`, partId: "StormblastBoltsPlayer", name: "Stormblast Bolts", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum of 30 active Bolts" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEMS}SkillGemBonespearField`, partId: "BonespearFieldPlayer", name: "Bonespear Field", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum 60 active bonespears" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEMS}SkillGemSpearfield`, partId: "SpearfieldPlayer", name: "Spearfield", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Maximum 70 active spears" },
  { facts: ["Limit"], decision: "not known", skillId: `${GEMS}SkillGemTrailOfCaltrops`, partId: "TriggeredTrailOfCaltropsPlayer", name: "Trail of Caltrops", reason: "The text gives a maximum number, but it does not use the word Limit.", text: "Caltrops can be active at once" },
  // Y5 and Y6: a text or a type about a duration, an area or the Strike Range, and no type that says that the changes apply.
  { facts: ["applies:Strike Range"], decision: "not known", skillId: `${GEMS}SkillGemPerfectDraw`, partId: "PerfectDrawPlayer", name: "Perfect Draw", reason: "The skill is not a Strike. No text says that the lines of the tree change its own bonus.", of: ["Perfect Dash"], text: "metre to [Melee] [Strike] Range" },
  { facts: ["applies:Strike Range"], decision: "not known", skillId: `${GEM}SkillGemGatheringStorm`, partId: "GatheringStormPlayer", name: "Gathering Storm", reason: "The skill is not a Strike. No text says that the lines of the tree change its own bonus.", of: ["Normal Dash", "Perfect Dash"], text: "metre to [Melee] [Strike] Range" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemStoneWard`, partId: "StoneWardActivePlayer", name: "Stone Ward", reason: OWN_DURATION, text: "[Guard] duration is" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemCloakOfDarkness`, partId: "CloakOfDarknessPlayer", name: "Cloak of Darkness", reason: OWN_DURATION, text: "[Guard] duration is" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemMantraOfDestruction`, partId: "MantraOfDestructionPlayer", name: "Mantra of Destruction", reason: OWN_DURATION, text: "[PurpleFlamesOfChayula|Purple Flames of Chayula] Duration is" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyLifeRemnants`, partId: "LifeRemnantsPlayer", name: "Life Remnants", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyRemnantsOfKalguur`, partId: "AscendancyMetaRemnantsOfKalguurPlayer", name: "Remnants of Kalguur", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemRemnantsOfKalguur`, partId: "MetaRemnantsOfKalguurPlayer", name: "Remnants of Kalguur", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemGrimFeast`, partId: "GrimFeastPlayer", name: "Grim Feast", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemManaRemnants`, partId: "ManaRemnantsPlayer", name: "Mana Remnants", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemSanguineRevelry`, partId: "SanguineRevelryPlayer", name: "Sanguine Revelry", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemScrapCollector`, partId: "ScrapCollectorPlayer", name: "Scrap Collector", reason: OWN_DURATION, text: "[Remnant|Remnants] last for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancySummonWaterDjinn`, partId: "SummonWaterDjinnPlayer", name: "Navira, the Last Mirage", reason: OWN_DURATION, text: "increased Mana Regeneration for 4 seconds" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyUnleash`, partId: "UnleashPlayer", name: "Unleash", reason: OWN_DURATION, text: "for a short duration" },
  { facts: ["Duration"], decision: "not known", skillId: "Metadata/items/Gems/SkillGemStaffUnleash", partId: "UnleashPlayer", name: "Unleash", reason: OWN_DURATION, text: "for a short duration" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemCrossbowRequiem`, partId: "CrossbowRequiemAmmoPlayer", name: "Requiem", reason: OWN_DURATION, text: "Requiem lasts for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemEmergencyReload`, partId: "EmergencyReloadPlayer", name: "Emergency Reload", reason: OWN_DURATION, text: "to deal more damage for a duration" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemResonatingShield`, partId: "ResonatingShieldPlayer", name: "Resonating Shield", reason: OWN_DURATION, text: "lose [Armour|Armour] for a duration" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemFlamewalker`, partId: "FlamewalkerPlayer", name: "Flamewalker", reason: OWN_DURATION, text: "which lasts" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemIntimidate`, partId: "IntimidatePlayer", name: "Intimidate", reason: OWN_DURATION, text: "[Intimidate|Intimidates] enemies for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemManaTempest`, partId: "ManaTempestPlayer", name: "Mana Tempest", reason: OWN_DURATION, text: "Effects of Mana Tempest linger for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemOakswornFlame`, partId: "OakswornFlamePlayer", name: "Oaksworn Flame", reason: OWN_DURATION, text: "dissipate after standing over them for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemPowerLeylines`, partId: "PowerLeylinesPlayer", name: "Power Leylines", reason: OWN_DURATION, text: "Standing over the area for the full duration" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemTasaliosCharge`, partId: "TasaliosChargePlayer", name: "Tasalio's Charge", reason: OWN_DURATION, text: "[Drenched|Drenches] targets for" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEMS}SkillGemChaosbolt`, partId: "WeaponGrantedChaosboltPlayer", name: "Chaos Bolt", reason: OWN_DURATION, text: "[Withered] lasts" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandFireDjinnFlameRunes`, partId: "CommandFireDjinnFireRunesPlayer", name: "Ruzhan's Gambit", reason: "Only a tag of the skill names a duration.", text: "" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandSandExplodeTeleport`, partId: "CommandSandDjinnExplosiveTeleportPlayer", name: "Kelari's Deception", reason: "Only a tag of the skill names a duration.", text: "" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandWaterDjinnESRecharge`, partId: "CommandWaterDjinnESRechargePlayer", name: "Navira's Well", reason: "Only a tag of the skill names a duration.", text: "" },
  { facts: ["Duration"], decision: "not known", skillId: `${GEM}SkillGemAscendancyCommandWaterDjinnOasis`, partId: "CommandWaterDjinnOasisPlayer", name: "Navira's Oasis", reason: "Only a tag of the skill names a duration.", text: "" },
  { facts: ["Duration"], decision: "no", skillId: `${GEM}SkillGemAscendancyShatteringConcoction`, partId: "ShatteringConcoctionPlayer", name: "Shattering Concoction", reason: "The text is about the duration of an ailment.", text: "increased [Freeze] Duration on enemies" },
  { facts: ["Duration"], decision: "no", skillId: `${GEM}SkillGemIncendiaryShot`, partId: "IncendiaryShotPlayer", name: "Incendiary Shot", reason: "The text is about the duration of an ailment.", text: "more [Ignite] duration" },
  { facts: ["Duration"], decision: "no", skillId: `${GEM}SkillGemMoltenBlast`, partId: "MoltenBlastPlayer", name: "Molten Blast", reason: "The text is about the duration of an ailment.", text: "more [Ignite] duration" },
  { facts: ["Duration"], decision: "no", skillId: `${GEM}SkillGemPrimalStrikes`, partId: "PrimalStrikesPlayer", name: "Primal Strikes", reason: "The text is about the duration of an ailment.", text: "refresh [Shock] duration" },
  { facts: ["Duration"], decision: "no", skillId: `${GEMS}SkillGemFrostflameNova`, partId: "FrostflameNovaPlayer", name: "Frostflame Nova", reason: "The text is about the duration of an ailment.", text: "refreshing the duration of their active [Ignite]" },
  { facts: ["Duration"], decision: "no", skillId: `${GEMS}SkillGemVipersBite`, partId: "VipersBitePlayer", name: "Viper's Bite", reason: "The text is about the duration of an ailment.", text: "its duration is refreshed" },
  { facts: ["Duration"], decision: "no", skillId: `${GEM}SkillGemHandOfChayula`, partId: "HandOfChayulaPlayer", name: "Hand of Chayula", reason: "The text is about the duration of a different skill.", text: "socketed [Curse|Curses] with increased duration" },
  { facts: ["Duration"], decision: "no", skillId: `${GEMS}SkillGemHexblast`, partId: "HexblastPlayer", name: "Hexblast", reason: "The text is about the duration of a different skill.", text: "removed [Curse] duration had expired" },
  { facts: ["Duration"], decision: "no", skillId: `${GEMS}SkillGemEclipse`, partId: "EclipsePlayer", name: "Eclipse", reason: "The text is about the duration of a different skill.", text: "[Shade|Shades]' durations are paused" },
  { facts: ["Area"], decision: "not known", skillId: `${GEM}SkillGemGalvanicShards`, partId: "ShockburstShardsPlayer", name: "Shockburst Shards", reason: OWN_AREA, text: "Pulse radius is" },
  { facts: ["Area"], decision: "not known", skillId: `${GEMS}SkillGemRunicTempering`, partId: "RunicTemperingPlayer", name: "Runic Tempering", reason: OWN_AREA, text: "Backlash radius is" },
  { facts: ["Area"], decision: "not known", skillId: `${GEMS}SkillGemDetonate`, partId: "DetonatePlayer", name: "Detonate", reason: OWN_AREA, text: "[Trigger] radius is" },
  { facts: ["Area"], decision: "not known", skillId: `${GEM}SkillGemAscendancyHollowForm`, partId: "MetaHollowFormPlayer", name: "Hollow Form", reason: OWN_AREA, text: "Images can be created within" },
  { facts: ["Area"], decision: "not known", skillId: `${GEMS}SkillGemFreezingShards`, partId: "FreezingShardsPlayer", name: "Freezing Shards", reason: "It has the type AreaSpell, and not the type Area. No text says it.", text: "Fires 5 [Projectile|Projectiles]" },
  { facts: ["Area"], decision: "no", skillId: `${GEM}SkillGemAscendancySummonInfernalHound`, partId: "SummonInfernalHoundPlayer", name: "Summon Infernal Hound", reason: "The text is about the area of a Minion.", text: "Enemies within a radius of" },
  { facts: ["Area"], decision: "no", skillId: `${GEM}SkillGemRavenousSwarm`, partId: "RavenousSwarmPlayer", name: "Ravenous Swarm", reason: "The text is about the area of a Minion.", text: "enemies within" },
  { facts: ["Area"], decision: "no", skillId: `${GEMS}SkillGemAscendancySupportingFire`, partId: "SupportingFirePlayer", name: "Supporting Fire", reason: "The text is about the area of a Minion.", text: "Minions from this skill have 1% increased Area of Effect" },
  { facts: ["Area"], decision: "no", skillId: `${GEM}SkillGemRagingSpirits`, partId: "RagingSpiritsPlayer", name: "Raging Spirits", reason: "The text is about the area of a different skill.", text: "metres of radius" },
  { facts: ["Area"], decision: "no", skillId: `${GEMS}SkillGemTriskelionCascade`, partId: "TriskelionCascadePlayer", name: "Triskelion Cascade", reason: "The text is about the area of a different skill.", text: "[Empowered] Skill has 40% less area of effect" },
  // Y7: does the text say that the Infusions of the skill are Remnants? Elemental Equilibrium changes only Remnants.
  { facts: ["InfusionRemnants"], decision: "yes", skillId: `${GEM}SkillGemLivingBombPlayer`, partId: "LivingBombPlayer", name: "Living Bomb", reason: "The text names the Infusion Remnants of the skill.", text: "[ElementalInfusion|Fire Infusion] [Remnant]" },
  { facts: ["InfusionRemnants"], decision: "yes", skillId: `${GEMS}SkillGemFrostBomb`, partId: "FrostBombPlayer", name: "Frost Bomb", reason: "The text names the Infusion Remnants of the skill.", text: "[ElementalInfusion|Infusion] [Remnant|Remnants]" },
  { facts: ["InfusionRemnants"], decision: "yes", skillId: `${GEMS}SkillGemOrbOfStorms`, partId: "OrbOfStormsPlayer", name: "Orb of Storms", reason: "The text names the Infusion Remnants of the skill.", text: "[ElementalInfusion|Lightning Infusion] [Remnant]" },
  { facts: ["InfusionRemnants"], decision: "yes", skillId: `${GEM}SkillGemColdSnap`, partId: "SnapPlayer", name: "Snap", reason: "The text names the Infusion Remnants of the skill.", text: "[ElementalInfusion|Infusion] [Remnant]" },
  { facts: ["InfusionRemnants"], decision: "yes", skillId: `${GEM}SkillGemSiphonElements`, partId: "SiphonElementsPlayer", name: "Siphon Elements", reason: "The text names the Infusion Remnants of the skill.", text: "[ElementalInfusion|Infusion] [Remnant]" },
  { facts: ["InfusionRemnants"], decision: "no", skillId: `${GEMS}SkillGemLightningWarp`, partId: "LightningWarpPlayer", name: "Lightning Warp", reason: "The text names an Infusion, and no Remnant.", text: "Creates a [Lightning] [ElementalInfusion|Infusion] on successful use" },
  { facts: ["InfusionRemnants"], decision: "no", skillId: `${GEMS}SkillGemPoweredByVerisium`, partId: "PoweredByVerisiumPlayer", name: "Powered by Verisium", reason: "The text names an Infusion, and no Remnant.", text: "to generate [VerisiumInfusion|Verisium Infusions]" },
];

/** The game data of a skill that decides if it needs a review. */
export interface SkillText {
  types: readonly string[];
  keywords: readonly string[];
  /** The texts of all its parts with their marks. */
  text: string;
  stats: readonly string[];
  /** The types of each part. */
  parts: readonly (readonly string[])[];
  /** The data has a number for the damage of a part, or a part deals damage over time. */
  hasDamage: boolean;
}
/**
 * The texts "Modifiers to X apply to Y" (Y1). The name X is the value of the fact "applies:X", and the reason of a line says it.
 * A line about X works for a skill with the decision "yes", also if the skill does not have the type that a line about X needs.
 */
export const CHANGE_TEXTS: Readonly<Record<string, RegExp>> = {
  "Projectile Speed": /Modifiers to \[Projectile\] speed/i,
  "the number of Projectiles": /Modifiers to (?:the )?number of \[?Projectile/i,
  "Projectile Damage": /Modifiers to \[Projectile\] Damage/i,
  "Cooldown Recovery Rate": /Modifiers to Cooldown Recovery Rate/i,
  "the number of Curses": /Modifiers to number of Additional \[Curse/i,
  "damage with Warcries": /Modifiers to Damage with \[Warcry/i,
  "Shade damage": /Modifiers to \[Shade\] damage/i,
  "Totem Life": /Modifiers to \[Totem\] Life/i,
  "Thorns damage": /(?:Modifiers|Increases and reductions) to \[Thorns\] damage/i,
  "Attack Speed": /modifiers to \[?Attack\]? speed/i,
  "increases to Attack Speed": /increases to \[?Attack\]? speed/i,
  "Cast Speed": /modifiers to cast speed/i,
  "Spell Damage": /Modifiers to \[Spell\] Damage/i,
  "Skill Effect Duration": /Modifiers to Skill Effect Duration/i,
  "the number of Impales": /Modifiers to number of \[Impale/i,
  "Light Radius": /Increases and reductions to \[LightRadius/i,
  "Squire Life": /Increases and reductions to Squire/i,
};
/** The texts of this kind that no entry of CHANGE_TEXTS knows. A test must find none. */
export const newChangeTexts = (text: string): string[] => text.split(/\n|(?<=\.)\s+/).filter((one) => /\b(?:modifiers|increases|reductions) to\b/i.test(one) && !Object.values(CHANGE_TEXTS).some((known) => known.test(one)));

const without = (...types: string[]) => (skill: SkillText): boolean => !types.some((type) => skill.types.includes(type));

/** Which skills need a decision, and for which facts. A new skill or a changed text without a decision fails a test. */
export const FACT_RULES: readonly { facts: readonly ReviewedFactName[]; applies: (skill: SkillText) => boolean }[] = [
  { facts: ["FireInfusion", "ColdInfusion", "LightningInfusion", "MaximumFireInfusions"], applies: ({ types, text }) => types.includes("GeneratesInfusion") || types.includes("ConsumesInfusion") || /infusion/i.test(text) },
  { facts: ["CreatesCompanion"], applies: (skill) => without("CreatesCompanion")(skill) && /companion/i.test(skill.text) },
  { facts: ["TamesBeasts"], applies: ({ text }) => /\|Beast\]/.test(text) && /\[(?:\w+\|)?Companion\]/.test(text) },
  { facts: ["MoltenFissures"], applies: ({ types, text }) => types.includes("CreatesFissure") || /\[MoltenFissure\b/.test(text) },
  { facts: ["DamageOverTime"], applies: (skill) => without("DamageOverTime")(skill) && (/damage over time|damage per second|venom per second/i.test(skill.text) || skill.stats.some((stat) => /_damage_to_deal_per_minute/.test(stat))) },
  { facts: ["SkillConsumesShock"], applies: (skill) => without("SkillConsumesShock")(skill) && /\[Consume\b[^\]]*\][^.]*\[Shock\b/.test(skill.text) },
  { facts: ["Hazard"], applies: (skill) => without("Hazard")(skill) && (skill.keywords.includes("Hazard") || /\[Hazard\b/.test(skill.text)) },
  // T2: a Trap is a Hazard, and the part with its damage does not have the type.
  { facts: ["Hazard"], applies: ({ parts }) => parts.some((types) => types.includes("ThrowsTrap") && types.includes("Hazard")) && parts.some((types) => types.includes("Hit") && !types.includes("Hazard")) },
  { facts: ["CommandsMinions"], applies: (skill) => without("CommandsMinions")(skill) && skill.keywords.includes("Command") },
  { facts: ["PerformsFinalStrike"], applies: (skill) => without("PerformsFinalStrike")(skill) && /final (?:strike|stab|hit|blow)/i.test(skill.text) },
  { facts: ["CreatesGroundEffect"], applies: ({ types, text }) => types.includes("CreatesGroundEffect") !== /\[\w*Ground[|\]]/.test(text) },
  { facts: ["NonWeaponAttack"], applies: (skill) => without("NonWeaponAttack")(skill) && skill.types.includes("Attack") && /not based on|not considered/.test(skill.text) },
  { facts: ["TriggersOtherSkill"], applies: (skill) => without("TriggersOtherSkill", "Triggered")(skill) && (skill.keywords.includes("Trigger") || /trigger/i.test(skill.text)) },
  { facts: ["GeneratesEnergy"], applies: (skill) => without("GeneratesEnergy")(skill) && /\[Energy\b/.test(skill.text) },
  { facts: ["InfusionRemnants"], applies: ({ types }) => types.includes("GeneratesInfusion") },
  ...Object.entries(CHANGE_TEXTS).map(([name, known]) => ({ facts: [`applies:${name}` as const], applies: ({ text }: SkillText) => known.test(text) })),
  { facts: ["ProjectilesNumberModifiersNotApplied"], applies: (skill) => (without("ProjectilesNumberModifiersNotApplied")(skill) ? /number of \[Projectile\b[^\]]*\] (?:fired )?cannot be modified/i.test(skill.text) : without("Projectile")(skill) || skill.parts.some((types) => types.includes("Projectile") && !types.includes("ProjectilesNumberModifiersNotApplied"))) },
  { facts: ["fixed speed"], applies: ({ text }) => /\bspeed (?:and )?cannot be modified/i.test(text) },
  { facts: ["movement speed"], applies: ({ text }) => /movement speed (?:modifiers )?instead of/i.test(text) },
  { facts: ["damage"], applies: ({ types, text, hasDamage }) => !hasDamage && (types.includes("Hit") || /\bdeals \d+ to \d+ \[/i.test(text)) },
  { facts: ["unscalable damage"], applies: ({ text }) => /\bunscalable\b|\bdamage equal to the stored\b/i.test(text) },
  { facts: ["Projectile"], applies: (skill) => without("Projectile")(skill) && (skill.types.includes("ProjectileSpeed") || skill.types.includes("ProjectileNumber") || skill.keywords.includes("Projectile") || /projectile/i.test(skill.text)) },
  { facts: ["Limit"], applies: (skill) => without("Limit")(skill) && /\[Limit\]|\bmaximum (?:of )?\d+ active\b|\bactive at once\b/i.test(skill.text) },
  { facts: ["Duration"], applies: (skill) => without("Duration")(skill) && (skill.keywords.includes("DurationSkill") || /\bdurations?\b|\bfor \d+(?:\.\d+)? seconds?\b|\blasts? (?:for )?\d/i.test(skill.text)) },
  { facts: ["Area"], applies: (skill) => without("Area")(skill) && (skill.types.includes("AreaSpell") || /\bradius\b|\barea of effect\b/i.test(skill.text)) },
  { facts: ["applies:Strike Range"], applies: (skill) => without("Strike")(skill) && /\bStrike\]? Range\b/i.test(skill.text) },
];

const detonated = (decision: DetonatedDecision | undefined): Readonly<Record<string, boolean>> => {
  switch (decision) {
    case "yes": return { "detonated": true };
    case "if Poisoned": return { "detonated if Poisoned": true };
    case "not known": return { "detonated with Oil": false };
    default: return {};
  }
};

/** The texts are "[Pierce|Pierces] all Targets", "Bolts [Pierce] 2 Targets", "[Pierce|Pierces] all Normal and Magic enemies" and "[Pierce] through enemies". A text about "Returning Projectiles" has no mark. */
const PIERCES = /(?<!cannot )\[Pierce(?:\|Pierces?)?\] (?:all|through|\d+) /i;
const NO_WARCRY = /cannot be \[Empowered(?:\|Empowered)?\] by \[Warcry/i;
/** The facts that a rule reads in the game text of a part, for all skills. */
export function textFacts({ active_skill, stat_sets = [] }: { active_skill?: object; stat_sets?: readonly { static?: object; per_level?: Readonly<Record<string, object>> }[] }): Readonly<Record<string, boolean>> {
  const { description } = (active_skill ?? {}) as { description?: string | null };
  const texts = stat_sets.flatMap((one) => [one.static, ...Object.values(one.per_level ?? {})]).flatMap((one) => Object.values((one as { stat_text?: Record<string, string> } | undefined)?.stat_text ?? {}));
  const all = [description ?? "", ...texts];
  return { ...(all.some((text) => PIERCES.test(text)) ? { "pierces": true } : {}), ...(all.some((text) => NO_WARCRY.test(text)) ? { "cannot be Empowered by Warcries": true } : {}) };
}

/** The reviewed facts of a part, for a need such as [detonated]. "false": the text does not settle it. undefined: the part has none. */
export function reviewedFacts(skillId: string, partId: string): Readonly<Record<string, boolean>> | undefined {
  const ofPart = (one: { skillId: string; partId: string }): boolean => one.skillId === skillId && one.partId === partId;
  const facts = {
    ...detonated(DETONATED_REVIEW.find(ofPart)?.decision),
    ...Object.fromEntries(REVIEWED_FACTS.flatMap((one) => (ofPart(one) && one.decision !== "no" ? one.facts.map((fact) => [fact, one.decision === "yes"]) : []))),
  };
  return Object.keys(facts).length === 0 ? undefined : facts;
}
