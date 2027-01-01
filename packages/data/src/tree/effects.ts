// What one line of a passive node does, in a form that the match rule reads (phase 4.2B, D-143).
// A line has one or more effects. An effect has a topic, the needs of a skill, and the states that must be true.
// The reviewed lists and the vocabulary write an effect as a short text. parseEffects reads this text:
//   "damage [Attack] [Melee|Projectile] [!Triggered] {Surrounded} {!LowMana} >Onslaught harm; armour {UsingShield}"
//   topic   what changes (TOPICS)
//   [applies:X]   the game text of the skill says that changes to X apply to it (CHANGE_TEXTS in reviewed-facts.ts).
//   [A|B]   one part of the skill has type A or B. [!A]: it does not have A. See FACT_WORDS for the facts that are not game types.
//   {A|B}   state A or B is true (states.ts). {!A}: the state is not true.
//   >A      the effect gives state A
//   gain(X:Y), convert(X:Y), only(Y)   the change of the damage types. X can be All. The percent is the first number of the game text.
//   harm    the effect makes the build worse
//   @A      the effect is also about the topic or the mark A (MARKS). "flasks @mana": Mana Recovery from Flasks
//   no[A|B], no{A|B}, no(A|B)   if the node is locked, the build has not one of these facts, states or subjects (topics and marks). Only if the game text says it directly, without a condition.
//   unsure[A|B], unsure{A|B}, unsure(A|B)   if the node is locked, it is not known if they still help the build. The game text changes them, and it does not settle the result.
//   instead(A>B)   if the node is locked, a line about A is about B.
//   full(A>B)      if the node is locked, all of A becomes B. A line that gives a base value of A is then about B, and a percentage of A does nothing.
//                  (VERIFIED DATA: the keyword StatConversion. "Percentage modifiers" are those of B only.)
//   base, percent  the line gives a base value of its topic, or a percentage of it. Only "full" reads it.
//   limit[X]{S}(A)   if the node is locked, a line about A, and a line about a skill part with the fact X, counts only with the state S. Without S, it is not known.
//   already(X>A)   each skill with only the damage type X has the result A without the line. The reason of "does not work" says it.
//   also(A|B)   the node gives the subject a second use. Then a removal by a different locked node is only "not known".
//   The needs of an effect limit its removals of facts and subjects to the skills that have these needs. Its states do not limit them.
//   reviewed-losses.ts has a decision for each sentence of the tree that takes something away.

import { DAMAGE_TYPES, type DamageChange, type DamageType } from "../mechanics/ailments.js";

/** "skill": the answer is for each skill. The defences and "general" are for the character. */
export type TopicScope = "skill" | "general" | "Armour" | "Evasion" | "Energy Shield" | "Block" | "Deflect";

interface Topic {
  words: string;
  scope: TopicScope;
  /** Names of preferences that this topic serves, in addition to its words. */
  preferences?: readonly string[];
  /** What the project does not do yet with such an effect. The reason of the line says it. */
  note?: string;
}
const topic = (words: string, scope: TopicScope, ...preferences: string[]): Topic => ({ words, scope, ...(preferences.length === 0 ? {} : { preferences }) });

export const TOPICS = {
  "damage": topic("damage", "skill"),
  "damage-over-time": topic("damage over time", "skill", "Damage over Time"),
  "extra-damage": topic("extra damage of a type", "skill", "Damage Gained as extra X"),
  "conversion": topic("the damage type", "skill", "Damage Conversion"),
  "added-damage": topic("added damage", "skill"),
  "penetration": topic("damage against resistances", "skill", "Resistance Penetration"),
  "crit": topic("Critical Hits", "skill", "Critical Hits", "Critical Hit Chance", "Critical Damage Bonus"),
  "accuracy": topic("Accuracy", "skill", "Accuracy", "Accuracy Rating"),
  "attack-speed": topic("Attack Speed", "skill", "Attack Speed", "Attack and Cast Speed", "Skill Speed"),
  "cast-speed": topic("Cast Speed", "skill", "Cast Speed", "Attack and Cast Speed", "Skill Speed"),
  "skill-speed": topic("Skill Speed", "skill", "Skill Speed"),
  "area": topic("Area of Effect", "skill", "Area of Effect", "AoE"),
  "duration": topic("duration", "skill", "Duration"),
  "projectiles": topic("Projectiles", "skill", "Projectile", "Projectile Speed", "Pierce", "Chaining"),
  "cooldown": topic("Cooldown", "skill", "Cooldown", "Cooldown Recovery Rate"),
  "cost": topic("the cost of skills", "skill"),
  "mana-cost": topic("the Mana cost of skills", "skill"),
  "reservation": topic("the Reservation of skills", "skill", "Reservation", "Spirit"),
  "skill-level": topic("skill levels", "skill"),
  "quality": topic("skill quality", "skill"),
  "additional-quality": topic("the additional quality effect of a skill", "skill"),
  "limit": topic("the limit of a skill", "skill", "Limit"),
  "range": topic("the reach of Strikes", "skill"),
  "ailment": topic("ailments", "skill", "Elemental Ailments", "Damaging Ailments"),
  "bleeding": topic("Bleeding", "skill", "Bleeding"),
  "poison": topic("Poison", "skill", "Poison"),
  "ignite": topic("Ignite", "skill", "Ignite", "Flammability"),
  "shock": topic("Shock", "skill", "Shock", "Lightning Ailments"),
  "chill": topic("Chill", "skill", "Chill"),
  "freeze": topic("Freeze", "skill", "Freeze", "Freeze Buildup"),
  "electrocute": topic("Electrocute", "skill", "Electrocution", "Lightning Ailments"),
  "stun": topic("Stun", "skill", "Stun", "Heavy Stun", "Stun buildup"),
  "pin": topic("Pin", "skill", "Pinned"),
  "daze": topic("Daze", "skill", "Daze"),
  "immobilise": topic("Immobilisation", "skill", "Immobilised", "Immobilisation buildup"),
  "armour-break": topic("Armour Break", "skill", "Armour Break"),
  "knockback": topic("Knockback", "skill", "Knockback"),
  "culling": topic("Culling Strike", "skill", "Culling Strike"),
  "explode": topic("explosions of killed enemies", "skill", "Explode"),
  "blind": topic("Blind", "skill", "Blind"),
  "exposure": topic("Exposure", "skill", "Exposure"),
  "withered": topic("Withered", "skill", "Withered"),
  "impale": topic("Impale", "skill", "Impale"),
  "slow": topic("Slow, Hinder and Maim", "skill", "Slow", "Maim", "Hinder"),
  "intimidate": topic("Intimidate", "skill", "Intimidate"),
  "leech": topic("Leech", "skill", "Leech", "Life Leech", "Mana Leech"),
  "curse": topic("Curses", "skill", "Curse"),
  "mark": topic("Marks", "skill", "Mark"),
  "warcry": topic("Warcries", "skill", "Warcry"),
  "minions": topic("Minions", "skill", "Minion"),
  "companions": topic("Companions", "skill", "Companion"),
  "traps": topic("Traps", "skill", "Trap"),
  "hazards": topic("Hazards", "skill", "Hazard"),
  "banner": topic("Banners", "skill", "Banner"),
  "aura": topic("Auras", "skill", "Aura"),
  "buff": topic("Buffs of your skills", "skill", "Buff"),
  "offering": topic("Offerings", "skill"),
  "meta": topic("Meta Skills and their Energy", "skill", "Meta Gems", "Energy", "Invocation"),
  "combo": topic("Combo", "skill", "Combo"),
  "glory": topic("Glory", "skill", "Glory"),
  "aftershock": topic("Aftershocks", "skill", "Aftershocks"),
  "fissures": topic("Fissures", "skill"),
  "shades": topic("Shades", "skill", "Shade"),
  "plants": topic("Plants", "skill", "Plant"),
  "seals": topic("Seals", "skill", "Seals and Sealed Skills"),
  "repeat": topic("repeated and echoed skills", "skill", "Repeatable", "Echoing Skills"),
  "infusions": topic("Elemental Infusions", "skill", "Elemental Infusions"),
  "charges": topic("Charges", "general", "Charges", "Power Charge", "Frenzy Charge", "Endurance Charge"),
  "charge-gain": topic("the gain of a Charge", "general", "Charges", "Power Charge", "Frenzy Charge", "Endurance Charge"),
  "totems": topic("Totems", "general", "Totem", "Ballista Totems"),
  "rage": topic("Rage", "general", "Rage"),
  "remnants": topic("Remnants", "general", "Remnant"),
  "archon": topic("Archon Buffs", "general", "Archon Buff"),
  "darkness": topic("Darkness and Stealth", "general", "Darkness", "Stealth"),
  "parry": topic("Parry", "general", "Parry", "Parried"),
  "thorns": topic("Thorns", "general", "Thorns"),
  "allies": topic("your allies", "general", "Allies"),
  "enemies": topic("weaker enemies", "general"),
  "life": topic("Life", "general", "maximum Life", "Life Regeneration rate"),
  "mana": topic("Mana", "general", "Mana Regeneration Rate", "High Mana"),
  "arcane-surge": topic("Arcane Surge", "general", "Mana", "Mana Regeneration Rate", "High Mana"),
  "spirit": topic("Spirit", "general", "Spirit"),
  "attributes": topic("attributes", "general", "Attributes", "Strength", "Dexterity", "Intelligence"),
  "resistances": topic("resistances", "general", "Resistances", "Elemental Resistances"),
  "damage-taken": topic("less damage taken", "general"),
  "movement": topic("movement", "general", "Movement Speed", "Travel"),
  "flasks": topic("Flasks", "general", "Flasks"),
  "mana-flasks": topic("Mana Flasks", "general", "Flasks"),
  "charms": topic("Charms", "general", "Charms"),
  "recoup": topic("Recoup", "general", "Recoup"),
  "threshold": topic("Stun and Ailment Threshold", "general", "Stun Threshold", "Elemental Ailment Threshold"),
  "protection": topic("protection from debuffs", "general"),
  "guard": topic("Guard and Runic Ward", "general", "Guard", "Runic Ward"),
  "presence": topic("Presence", "general", "Presence"),
  "onslaught": topic("Onslaught", "general", "Onslaught"),
  "equipment": topic("equipment", "general", "Equipment"),
  "weapon-pair": { ...topic("the items that you can equip together", "general", "Equipment"), note: "The weapon check of this project does not use this node yet" },
  "new-skill": topic("a new skill", "general"),
  "points": topic("passive points", "general"),
  "other": topic("a special rule", "general"),
  "armour": topic("Armour", "Armour", "Armour"),
  "evasion": topic("Evasion", "Evasion", "Evasion", "Evasion Rating"),
  "energy-shield": topic("Energy Shield", "Energy Shield", "Energy Shield", "Energy Shield Recharge"),
  "energy-shield-recharge": topic("the Energy Shield Recharge", "Energy Shield", "Energy Shield", "Energy Shield Recharge"),
  "block": topic("Block", "Block", "Block", "Block chance"),
  "deflection": topic("Deflection", "Deflect", "Deflect"),
} satisfies Readonly<Record<string, Topic>>;
export type TopicId = keyof typeof TOPICS;
export const topicOf = (id: TopicId): Topic => TOPICS[id];

/** Smaller subjects than a topic. An effect has one only if a locked node can take exactly this part away. The page does not show them as a topic. */
export const MARKS = {
  "maximum-life": "maximum Life",
  "life-conversion": "the conversion of maximum Life",
  "life-recovery": "Life recovery that is not Leech",
  "life-recovery-rate": "the Life Recovery rate",
  "life-regeneration": "Life Regeneration",
  "life-leech": "Life Leech",
  "life-flasks": "Life Flasks",
  "life-flask-recovery": "Life Recovery from Flasks",
  "life-cost": "the Life cost of skills",
  "mana-regeneration": "the Mana Regeneration Rate",
  "mana-flask-recovery": "Mana Recovery from Flasks",
  "energy-shield-recovery": "the recovery of Energy Shield",
  "energy-shield-regeneration": "the recovery of Energy Shield from Regeneration",
  "recharge-interrupt": "what interrupts the Energy Shield Recharge",
  "recharge-skill": "a skill that starts the Energy Shield Recharge",
  "power-charge-use": "the use of a Power Charge",
  "energy-shield-value": "a value from your maximum Energy Shield",
  "energy-shield-threshold": "a Stun or Ailment Threshold from your maximum Energy Shield",
  "damage-from-mana": "Damage that is taken from Mana before Life",
  "arcane-surge-gain": "a way to get Arcane Surge",
  "critical-hits": "your Critical Hits",
  "curse-duration": "the duration of your Curses",
  "armour-break-damage": "the damage type that Fully Broken Armour increases",
  "shock-damage-types": "one more damage type that can Shock",
  "culling-gain": "a way to get Culling Strike",
  "leech-at-full-life": "Life Leech that does not stop at full Life",
  "evasion-value": "something that depends on your Evasion Rating",
  "maximum-block": "the maximum Block chance",
  "chaos-damage-taken": "less Chaos Damage for you",
  "block-chance": "the chance to Block",
  "detonation-time": "the Detonation Time",
  "rage-effect": "the effect of Rage",
  "rage-bonus": "a bonus that each Rage also grants",
  "rage-loss": "the inherent loss of Rage",
  "shock-chance": "the chance to Shock",
  "poison-stacks": "more than one of your Poisons on a target",
  "other-damage-gain": "damage of a type that is not Fire",
  "infusion-type": "Elemental Infusions of one type",
  "bleeding-on-you": "Bleeding on you",
  "poison-on-you": "Poison on you",
  "chill-on-you": "Chill on you",
  "ignite-on-you": "Ignite on you",
  "damaging-ailments-on-you": "Damaging Ailments on you",
  "shock-on-you": "Shock on you",
  "crits-on-you": "Critical Hits against you",
  "unlucky-hits-on-you": "Unlucky Damage of the Hits against you",
  "slows-on-you": "Slows on you",
  "maim-on-you": "Maim on you",
  "blind-on-you": "Blind on you",
  "corrupted-blood-on-you": "Corrupted Blood on you",
  "light-stun-on-you": "Light Stun on you",
  "stun-on-you": "a Stun on you",
} as const satisfies Readonly<Record<string, string>>;
export type SubjectId = TopicId | keyof typeof MARKS;
/** The names of preferences that are exactly a mark. */
const MARK_NAMES: Readonly<Partial<Record<keyof typeof MARKS, readonly string[]>>> = {
  "block-chance": ["Chance to Block", "Block chance"],
  "curse-duration": ["Curse Duration"],
  "detonation-time": ["Detonation Time"],
  "rage-effect": ["Rage effect"],
  "shock-chance": ["chance to Shock"],
};
/** The names of the smaller subjects of an effect. */
export const markNames = (id: SubjectId): readonly string[] => MARK_NAMES[id as keyof typeof MARKS] ?? [];
/** The topic of a subject. A smaller subject is for each build. */
export const subjectTopic = (id: SubjectId): Topic => (Object.hasOwn(MARKS, id) ? { words: MARKS[id as keyof typeof MARKS], scope: "general" } : topicOf(id as TopicId));
export const subjectWords = (id: SubjectId): string => subjectTopic(id).words;

/** One part of a skill must have one of the facts ("not": none of them). */
export interface Need {
  any: readonly string[];
  not?: true;
}
/** One of the states must be true ("not": none of them). */
export interface StateNeed {
  any: readonly string[];
  not?: true;
}

export interface TreeEffect {
  topic: TopicId;
  /** Other subjects that the effect is also about. A locked node can take one of them away. */
  about?: readonly SubjectId[];
  needs: readonly Need[];
  states: readonly StateNeed[];
  gives?: readonly string[];
  harm?: true;
  /** The effect gives a base value of its topic, or a percentage of it. Only "full" reads it. */
  amount?: "base" | "percent";
  /** The change of the damage types of a skill. The mechanics library (rule "damage-conversion") reads it. */
  changes?: readonly EffectChange[];
  /** What the build loses if the node is locked (decision 22). */
  removes?: Removes;
  /** The subjects that get a second use if the node is locked. */
  alsoUses?: readonly SubjectId[];
  /** If the node is locked, a line about the first subject is about the second one. */
  replaces?: readonly { from: SubjectId; to: SubjectId }[];
  /** If the node is locked, all of the first value becomes the second one. */
  full?: readonly { from: SubjectId; to: SubjectId }[];
  /** If the node is locked, a line about the subjects or about a part with the facts needs the state. */
  limits?: readonly Limit[];
  /** This damage type has the result without the line. Only the reason "does not work" reads it. */
  already?: { damage: DamageType; about: SubjectId };
}
export interface Limit {
  facts: readonly string[];
  state: string;
  topics: readonly SubjectId[];
}
export interface Subjects {
  facts: readonly string[];
  states: readonly string[];
  topics: readonly SubjectId[];
}
/** "unsure": the locked node changes it, and it is not known if it still helps the build. */
export type Removes = Readonly<Record<"no" | "unsure", Subjects>>;
export type EffectChange = Pick<DamageChange, "from" | "to" | "percent" | "kind"> | { kind: "remove damage"; damage: DamageType };

const ONLY_OVER_TIME = "deals this damage only over time, and damage over time cannot benefit from damage Gain";
/**
 * The facts of a skill part that are not a type of the game data, and good words for the types that occur often.
 * "yes" is the text for a part that has the fact. "no" is the text for a skill that does not have it.
 */
export const FACT_WORDS: Readonly<Record<string, readonly [yes: string, no: string, subject?: string]>> = {
  "damage": ["deals damage", "deals no damage by itself"],
  // Only for a line that gains extra damage. The other facts of the line already show that the skill deals the damage.
  "hits with:any": ["deals damage", ONLY_OVER_TIME, "extra damage"],
  ...Object.fromEntries(DAMAGE_TYPES.map((type) => [`hits with:${type}`, [`deals ${type} damage`, ONLY_OVER_TIME, "extra damage"]] as const)),
  "weapon attack": ["attacks with your weapon", "does not attack with your weapon"],
  "can crit": ["can be a Critical Hit", "does not hit, so it cannot be a Critical Hit"],
  "ailment": ["can cause an ailment", "causes no ailment by itself"],
  "damaging ailment": ["can cause a Damaging Ailment", "causes no Damaging Ailment by itself"],
  "Attack": ["is an Attack", "is not an Attack"],
  "Spell": ["is a Spell", "is not a Spell"],
  "Hit": ["hits", "does not hit"],
  "Melee": ["is a Melee skill", "is not a Melee skill"],
  "Area": ["has an area", "has no area", "areas"],
  "Projectile": ["fires Projectiles", "fires no Projectiles", "Projectiles"],
  "ProjectilesNumberModifiersNotApplied": ["does not use changes to the number of Projectiles", "uses changes to the number of Projectiles", "more Projectiles"],
  "Duration": ["has a duration", "has no duration", "a duration"],
  "Channel": ["is a Channelling skill", "is not a Channelling skill"],
  "Slam": ["is a Slam", "is not a Slam"],
  "Strike": ["is a Strike", "is not a Strike"],
  "Cooldown": ["has a Cooldown", "has no Cooldown"],
  "Triggered": ["is triggered", "is not triggered"],
  "HasReservation": ["reserves Spirit", "reserves no Spirit"],
  "AppliesCurse": ["is a Curse", "is not a Curse"],
  "Mark": ["is a Mark", "is not a Mark"],
  "Warcry": ["is a Warcry", "is not a Warcry"],
  "CreatesMinion": ["creates Minions", "creates no Minions"],
  "CommandsMinions": ["commands Minions", "commands no Minions"],
  "CreatesCompanion": ["creates a Companion", "creates no Companion"],
  "SummonsTotem": ["creates a Totem", "creates no Totem"],
  "UsedByTotem": ["is used by a Totem", "is not used by a Totem"],
  "DamageOverTime": ["deals damage over time", "deals no damage over time by itself"],
  "Persistent": ["is a Persistent skill", "is not a Persistent skill"],
  "Shapeshift": ["changes your shape", "does not change your shape"],
  "Fire": ["is a Fire skill", "is not a Fire skill"],
  "Cold": ["is a Cold skill", "is not a Cold skill"],
  "Lightning": ["is a Lightning skill", "is not a Lightning skill"],
  "Chaos": ["is a Chaos skill", "is not a Chaos skill"],
  "Physical": ["is a Physical skill", "is not a Physical skill"],
  "CommandableMinion": ["creates Minions that you can command", "creates no Minions that you can command"],
  "Minion": ["is a Minion skill", "is not a Minion skill"],
  "Buff": ["is a Buff", "is not a Buff"],
  "Aura": ["is an Aura", "is not an Aura"],
  "Banner": ["is a Banner", "is not a Banner"],
  "Herald": ["is a Herald", "is not a Herald"],
  "Offering": ["is an Offering", "is not an Offering"],
  "Meta": ["is a Meta Skill", "is not a Meta Skill"],
  "Invocation": ["is an Invocation", "is not an Invocation"],
  "Limit": ["has a Limit", "has no Limit", "a Limit"],
  "unscalable damage": ["deals only unscalable damage, so changes to damage do not apply", "deals damage that you can change", "damage"],
  ...Object.fromEntries(["fixed speed", "fixed Attack Speed"].map((fact) => [fact, ["has a speed that cannot change", "has a speed that you can change", "speed"]] as const)),
  "unscalable conversion": ["deals unscalable damage", "deals no unscalable damage", "a conversion of damage"],
  "movement speed for Skill Speed": ["uses your movement speed instead of Attack Speed", "does not use your movement speed", "speed"],
  "movement speed": ["uses your movement speed instead of Attack Speed", "does not use your movement speed", "speed"],
  "Grenade": ["is a Grenade skill", "is not a Grenade skill"],
  "Hazard": ["creates a Hazard", "creates no Hazard"],
  "ShieldSkill": ["is a Shield skill", "is not a Shield skill"],
  "Plant": ["is a Plant skill", "is not a Plant skill"],
  "Storm": ["is a Storm skill", "is not a Storm skill"],
  "CreatesFissure": ["creates Fissures", "creates no Fissures"],
  "CreatesShades": ["creates Shades", "creates no Shades"],
  "CreatesSandDisk": ["creates Sand Disks", "creates no Sand Disks"],
  "CreatesGroundEffect": ["creates a ground effect", "creates no ground effect"],
  "CanGainGlory": ["needs Glory", "does not need Glory"],
  "ComboStacking": ["uses Combo", "does not use Combo"],
  "ConsumesCharges": ["consumes Charges", "consumes no Charges"],
  "ConsumesInfusion": ["consumes Elemental Infusions", "consumes no Elemental Infusions"],
  "GeneratesInfusion": ["creates Elemental Infusions", "creates no Elemental Infusions"],
  "GeneratesEnergy": ["gets Energy", "gets no Energy"],
  "ThrowsTrap": ["throws a Trap", "throws no Trap"],
  "TriggeredByTrap": ["is triggered by a Trap", "is not triggered by a Trap"],
  "TriggersOtherSkill": ["triggers other skills", "triggers no other skills"],
  "one duration": ["has only one duration", "has more than one duration or none"],
  // The facts of reviewed-facts.ts.
  "cannot be Empowered by Warcries": ["cannot be Empowered by Warcries", "can be Empowered by Warcries"],
  "pierces": ["Pierces targets without a support", "does not Pierce targets without a support"],
  "AppliesDecay": ["inflicts Decay", "does not inflict Decay"],
  "TamesBeasts": ["captures Beasts with Tame Beast", "does not capture Beasts with Tame Beast"],
  ...Object.fromEntries(["Fire", "Cold", "Lightning"].map((type) => [`${type}Infusion`, [`makes or uses ${type} Infusions`, `makes and uses no ${type} Infusions`]] as const)),
  ...Object.fromEntries(["Fire", "Cold", "Lightning"].map((type) => [`Makes${type}Infusion`, [`makes ${type} Infusions`, `makes no ${type} Infusions`]] as const)),
  "InfusionRemnants": ["makes Infusion Remnants", "makes no Infusion Remnants"],
  "MaximumFireInfusions": ["has a limit from your maximum Fire Infusions", "has no limit from your maximum Fire Infusions"],
  "MoltenFissures": ["creates Molten Fissures", "creates no Molten Fissures"],
  "detonated": ["has an effect that a Detonator Skill detonates", "has nothing that a Detonator Skill detonates"],
  "detonated with Oil": ["has an effect that a Detonator Skill detonates", "has nothing that a Detonator Skill detonates"],
  "detonated if Poisoned": ["has an effect at a Poisoned target that a Detonator Skill detonates", "has nothing that a Detonator Skill detonates"],
  "Detonator": ["is a Detonator", "is not a Detonator"],
  "Triggerable": ["can be triggered by a different skill", "cannot be triggered by a different skill"],
  "InbuiltTrigger": ["triggers by itself", "does not trigger by itself"],
  "each fact": ["is a skill of the build", "is not a skill of the build"],
  "can use:Warstaff": ["can use a Quarterstaff", "cannot use a Quarterstaff"],
  "default:Shock": ["can cause Shock only with Lightning damage", "does not cause Shock with Lightning damage only"],
  "NonWeaponAttack": ["attacks without your weapon", "attacks with your weapon"],
  "SkillConsumesFrenzyChargesOnUse": ["consumes Frenzy Charges", "consumes no Frenzy Charges"],
  "SkillConsumesPowerChargesOnUse": ["consumes Power Charges", "consumes no Power Charges"],
  "SkillConsumesShock": ["consumes Shock", "does not consume Shock"],
  ...Object.fromEntries(["Strength", "Dexterity", "Intelligence"].map((attribute) => [`requires:${attribute}`, [`requires ${attribute}`, `does not require ${attribute}`]] as const)),
  // "hit deals": the same for a line about Hits, so the damage over time of the skill does not count.
  ...Object.fromEntries(["deals", "hit deals"].flatMap((kind) => DAMAGE_TYPES.map((type) => [`${kind}:${type}`, [`deals ${type} damage`, `deals no ${type} damage`]] as const))),
  ...Object.fromEntries(["Shock", "Ignite", "Freeze", "Chill", "Poison", "Bleeding"].map((ailment) => [`causes:${ailment}`, [`can cause ${ailment}`, `does not cause ${ailment} by itself`]] as const)),
};

/**
 * The names that a player can select for a fact, if the name is not the fact itself.
 * VERIFIED DATA for the names that are a tag: each skill of the pinned data with the type also has the tag with this name. "Command" is not here, because 11 of the 27 skills with the type CommandsMinions do not have that tag.
 */
const FACT_NAMES: Readonly<Record<string, readonly string[]>> = {
  "ActiveBlock": ["Blocking"],
  "AppliesCurse": ["Curse"],
  "AppliesDecay": ["Decay"],
  "Area": ["AoE", "Area of Effect"],
  "Cascadable": ["Cascadable Skills"],
  "Channel": ["Channelling"],
  "CreatesCompanion": ["Companion"],
  "CreatesMinion": ["Minion"],
  "CreatesUndeadMinion": ["Undead", "Minion"],
  "CrossbowAmmoSkill": ["Ammunition"],
  "DamageOverTime": ["Damage over Time"],
  "DetonatesAfterTime": ["Detonation Time"],
  // The state Detonator of the same effect has the names.
  "detonated": [],
  "detonated with Oil": [],
  "detonated if Poisoned": [],
  // The topic of the same effect has the name "Elemental Infusions".
  "FireInfusion": [],
  "ColdInfusion": [],
  "LightningInfusion": [],
  "MakesFireInfusion": [],
  "MakesColdInfusion": [],
  "MakesLightningInfusion": [],
  "MaximumFireInfusions": [],
  "InfusionRemnants": [],
  "IceCrystal": ["Ice Crystals"],
  "PerformsFinalStrike": ["Final Strike"],
  "SummonsTotem": ["Totem"],
  "TamesBeasts": ["Companion"],
  "ThrowsTrap": ["Trap"],
  // A Spell that an Invocation can trigger. The state InvocationSkill has the name.
  "Triggerable": [],
  "Triggered": ["Trigger"],
  "TriggeredByTrap": ["Trap"],
  "UsedByTotem": ["Totem"],
};
/** A fact with a value that says what the skill deals or causes. "requires" and "can use" are not about the value. */
const VALUE_FACT = /^(?:deals|hits with|hit deals|causes|default):(.+)$/;
/** The names of a fact as a word: "deals:Lightning" gives "Lightning". */
export const factNames = (fact: string): readonly string[] => (fact.includes(":") ? (VALUE_FACT.exec(fact)?.slice(1) ?? []) : (FACT_NAMES[fact] ?? [fact]));

const APPLIES = "applies:";
/** The words of a type with no entry: "GeneratesRemnants" gives "generates remnants". */
export function factWords(fact: string, state: boolean): string {
  if (fact.startsWith(APPLIES)) return state ? `uses changes to ${fact.slice(APPLIES.length)}` : `has no text that applies changes to ${fact.slice(APPLIES.length)}`;
  const known = FACT_WORDS[fact];
  if (known !== undefined) return known[state ? 0 : 1];
  const words = fact.replace(/([a-z])([A-Z])/g, "$1 $2");
  return state ? `has the type "${words}"` : `does not have the type "${words}"`;
}

/**
 * The words for a skill that has one of these facts, or none of them. Facts of one kind share the words:
 * "deals no Physical or Fire damage", and not "deals no Physical damage, and it deals no Fire damage".
 */
export function factsWords(facts: readonly string[], state: boolean): string {
  const kinds = new Map<string, string[]>();
  // "The skill fires no Projectiles" is the reason. That no text applies the change adds nothing.
  const own = facts.filter((fact) => !fact.startsWith(APPLIES));
  for (const fact of own.length > 0 ? own : facts) {
    const value = VALUE_FACT.exec(fact)?.[1];
    const words = factWords(fact, state);
    const kind = value === undefined ? words : words.replace(value, "#");
    kinds.set(kind, [...(kinds.get(kind) ?? []), ...(value === undefined ? [] : [value])]);
  }
  return [...kinds].map(([kind, values]) => kind.replace("#", orList(values))).join(state ? " or " : ", and it ");
}
/** What a text changes, if it is not the skill itself. */
const CHANGED: Readonly<Record<string, string>> = { "Totem Life": "changes to Totem Life apply to the Minions of", "increases to Attack Speed": "increases to Attack Speed apply to the Critical Damage Bonus of" };
/** The reason that a skill has a fact, or that the data does not settle it. */
export function factSentence(name: string, fact: string, known: boolean): string {
  const change = fact.startsWith(APPLIES) ? fact.slice(APPLIES.length) : undefined;
  if (known) return change === undefined ? `${name} ${factWords(fact, true)}.` : `The game text says that ${CHANGED[change] ?? `changes to ${change} apply to`} ${name}.`;
  const subject = change ?? FACT_WORDS[fact]?.[2];
  return subject === undefined ? `The data does not show if ${name} ${factWords(fact, true)}.` : `The data does not show if a line about ${subject} applies to ${name}.`;
}
export const orList = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`);

const TOKEN = /^(?:\[(!?)([^\]]+)\]|\{(!?)([^}]+)\}|>(\S+)|(harm)|(gain|convert|only)\((?:([A-Za-z]+):)?([A-Za-z]+)\)|@(\S+)|(no|unsure)(?:\[([^\]]+)\]|\{([^}]+)\}|\(([^)]+)\))|also\(([^)]+)\)|(instead|full)\(([^)>]+)>([^)]+)\)|limit\[([^\]]+)\]\{([^}]+)\}\(([^)]+)\)|(base|percent)|already\(([^)>]+)>([^)]+)\))$/;

const damageType = (name: string | undefined): DamageType => {
  const type = DAMAGE_TYPES.find((known) => known === name);
  if (type === undefined) throw new Error(`"${name}" is not a damage type.`);
  return type;
};

const subjectId = (name: string): SubjectId => {
  if (!Object.hasOwn(TOPICS, name) && !Object.hasOwn(MARKS, name)) throw new Error(`"${name}" is not a topic or a mark.`);
  return name as SubjectId;
};

/** Reads the short text of one or more effects. A fault in the text is an error. "gameText" gives the percent of a change of the damage types. */
export function parseEffects(text: string, gameText = ""): TreeEffect[] {
  return text.split(";").map((one) => {
    const [id, ...rest] = one.trim().match(/(?:no|unsure)?\[[^\]]+\]|(?:no|unsure)?\{[^}]+\}|\S+/g) ?? [];
    if (id === undefined || !Object.hasOwn(TOPICS, id)) throw new Error(`The effect "${one.trim()}" has no known topic.`);
    const needs: Need[] = [];
    const states: StateNeed[] = [];
    const gives: string[] = [];
    const changes: EffectChange[] = [];
    const about: SubjectId[] = [];
    const alsoUses: SubjectId[] = [];
    const replaces: { from: SubjectId; to: SubjectId }[] = [];
    const full: { from: SubjectId; to: SubjectId }[] = [];
    let amount: TreeEffect["amount"];
    const limits: Limit[] = [];
    const nothing = (): { facts: string[]; states: string[]; topics: SubjectId[] } => ({ facts: [], states: [], topics: [] });
    const removes = { no: nothing(), unsure: nothing() };
    let already: TreeEffect["already"];
    let harm = false;
    for (const word of rest) {
      const found = TOKEN.exec(word);
      if (found === null) throw new Error(`The effect "${one.trim()}" has the wrong word "${word}".`);
      const [, notNeed, need, notState, state, given, isHarm, change, from, to, also, removal, facts, taken, topics, secondUse, becomes, before, after, limitFacts, limitState, limitTopics, value, alreadyFrom, alreadyAbout] = found;
      if (need !== undefined) needs.push({ any: need.split("|"), ...(notNeed === "!" ? { not: true } : {}) });
      if (state !== undefined) states.push({ any: state.split("|"), ...(notState === "!" ? { not: true } : {}) });
      if (given !== undefined) gives.push(given);
      harm ||= isHarm !== undefined;
      if (also !== undefined) about.push(subjectId(also));
      if (secondUse !== undefined) alsoUses.push(...secondUse.split("|").map(subjectId));
      if (alreadyFrom !== undefined) already = { damage: damageType(alreadyFrom), about: subjectId(alreadyAbout!) };
      if (value !== undefined) amount = value as "base" | "percent";
      if (before !== undefined) (becomes === "full" ? full : replaces).push({ from: subjectId(before), to: subjectId(after!) });
      if (limitState !== undefined) limits.push({ facts: limitFacts!.split("|"), state: limitState, topics: limitTopics!.split("|").map(subjectId) });
      if (removal !== undefined) {
        const list = removes[removal as "no" | "unsure"];
        list.facts.push(...(facts?.split("|") ?? []));
        list.states.push(...(taken?.split("|") ?? []));
        list.topics.push(...(topics?.split("|").map(subjectId) ?? []));
      }
      if (change === "only") changes.push(...DAMAGE_TYPES.filter((type) => type !== damageType(to)).map((damage) => ({ kind: "remove damage" as const, damage })));
      else if (change !== undefined) {
        const percent = Number(/\d+(?:\.\d+)?/.exec(gameText)?.[0]);
        if (!(percent > 0)) throw new Error(`The change "${word}" has no percent in the game text "${gameText}".`);
        changes.push({ from: from === "All" ? "All" : damageType(from), to: damageType(to), percent, kind: change === "gain" ? "gain as extra" : "convert" });
      }
    }
    const removing = Object.values(removes).some((list) => Object.values(list).some((names) => names.length > 0));
    return { topic: id as TopicId, ...(about.length === 0 ? {} : { about }), needs, states, ...(gives.length === 0 ? {} : { gives }), ...(harm ? { harm: true } : {}), ...(amount === undefined ? {} : { amount }), ...(changes.length === 0 ? {} : { changes }), ...(removing ? { removes } : {}), ...(alsoUses.length === 0 ? {} : { alsoUses }), ...(replaces.length === 0 ? {} : { replaces }), ...(full.length === 0 ? {} : { full }), ...(limits.length === 0 ? {} : { limits }), ...(already === undefined ? {} : { already }) };
  });
}
