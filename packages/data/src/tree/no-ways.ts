// The skills whose game text names a state and that are not a way for it (phase 4.2B). Only the tests read this file, and the page does not load it.
// Each skill of the product that names the keyword of a state has a way in states.ts, or a decision here. A new skill, or a changed text, without one of them fails a test.
// A decision is a review by hand of the full game text (VERIFIED DATA, skills.json of the pinned data).
// Not here: the states that need no text of a skill (normal play, weapons and equipment), and the states that the ailment rules, the skill types or reviewed-facts.ts decide, for example a Poisoned enemy, an Attack or a Detonator.

/** The words of the keyword of each state. The test looks for them in the description and in the stats of a skill. */
export const STATE_WORDS: Readonly<Record<string, RegExp>> = {
  LowLife: /Low Life/i, LowMana: /Low Mana/i, SkillCostsLife: /Life Costs?|costs? Life/i, RunicWard: /Runic Ward|Spends Ward/i, HaveRecoup: /Recoup/i, CurseOnSelf: /you are Cursed|reflected/i,
  InStealth: /Stealth/i, Ambushing: /Ambush|from Stealth/i, DemonForm: /Demon Form/i, BloodStance: /Blood Stance|Blood and Sand/i, SandStance: /Sand Stance|Blood and Sand/i, Readied: /Ready Stance/i, Shapeshifted: /Shapeshift|(?:animal|Bear|Wolf|Werewolf|Wyvern) form/i, Channelling: /Channel/i, Combo: /Combo/i,
  SpellEchoed: /\bEcho/i, Seals: /\bSeals?\b/i, Pierced: /Pierc/i, ProjectilesFork: /\bFork/i, Empowered: /Empower/i, AncestrallyBoosted: /Ancestrally Boost/i, VampiricallyBoosted: /Vampirically Boost/i, DivineFragment: /Fragments? of Divinity/i,
  FrenzyCharge: /Frenzy Charge/i, PowerCharge: /Power Charge/i, EnduranceCharge: /Endurance Charge/i, HaveRage: /\bRage\b/i, AffectedByArcaneSurge: /Arcane Surge/i, Onslaught: /Onslaught/i, UnholyMight: /Unholy Might/i, ArchonBuff: /Archon/i, PuppetMaster: /Puppet Master/i, Satiated: /Satiated/i, Defiler: /Defiler/i, AffectedByHerald: /Herald/i,
  Remnant: /Remnant/i, LeechingLife: /Leech[^.]*Life|Life Leech/i, LeechingMana: /Leech[^.]*Mana|Mana Leech/i, LeechingEnergyShield: /Leech[^.]*Energy Shield|Energy Shield Leech/i, HaveThorns: /Thorns/i,
  HaveTotem: /Totem/i, HaveMinion: /Minion/i, CompanionInPresence: /Companion/i, BannerPlanted: /Banner/i, ConsumedCorpse: /Corpse/i, ConsumedBleeding: /Consum[^.]*Bleeding/i,
  "enemy:BloodBoil": /Blood Boil|Boiling Blood/i, "enemy:NecroticPoison": /Necrotic/i, "enemy:Burning": /\bBurn/i, "enemy:Sapped": /\bSap(?:ped|s)?\b/i, "enemy:Brittle": /Brittle/i, "enemy:Scorched": /Scorch/i, "enemy:Electrocuted": /Electrocut/i, "enemy:Pinned": /\bPin(?:s|ned|ning)?\b/i, "enemy:Immobilised": /Immobilis/i,
  "enemy:Dazed": /\bDaz/i, "enemy:Blinded": /\bBlind/i, "enemy:Maimed": /\bMaim/i, "enemy:Hindered": /\bHinder/i, "enemy:Slowed": /\bSlow(?:s|ed|ing)?\b/i, "enemy:HasExposure": /Exposure/i, "enemy:Intimidated": /Intimidat/i, "enemy:Withered": /\bWither/i, "enemy:Impaled": /\bImpal/i,
  "enemy:Cursed": /\bCurse/i, "enemy:Marked": /\bMark(?:s|ed)?\b/i, "enemy:OpenWeakness": /Open Weakness/i, "enemy:HighAlert": /High Alert/i, BreakArmour: /Break[^.]{0,30}Armour|Armour Break|Broken Armour/i, CullingStrike: /Culling|\bCull/i, Knockback: /Knock\w*(?: \w+){0,2} ?Back|Knockback|knock them/i,
  JaggedGround: /Jagged Ground/i, BloodGround: /Blood Ground|Blood Pool|pools? of blood/i, OnChilledGround: /Chilled Ground/i, OnShockedGround: /Shocked Ground/i, OnIgnitedGround: /Ignited Ground/i, BuriedBlade: /Buried Blade/i,
  HasBlock: /\bBlock/i, BlockedRecently: /\bBlock/i, Parry: /Parry|Parried/i, "enemy:Parried": /Parry|Parried/i, HaveDeflection: /Deflect/i,
};

/** A skill with one of these types also needs a way or a decision, because a type does not say what the skill does. */
export const STATE_TYPES: Readonly<Record<string, readonly string[]>> = { Empowered: ["Warcry", "EmpowersOtherSkill"] };

const SPENDS = "It spends or consumes it, or it is stronger with it.";
const NEEDS = "It does something with it, or when it occurs. It does not give it.";
const CANNOT = "The text says that it cannot.";
const OTHER = "The word has a different meaning here, or it is about a different thing.";
const SOCKETED = "It uses a socketed skill. That skill gives the state.";
const FOR_OTHERS = "Only the Minion, the totem or the enemy has it, and not the player.";
const NOT_SETTLED = "The text does not settle it. The report of phase 4.2B has it as an open point.";

export interface NoWay { state: string; why: string; skills: readonly string[] }
export const NO_WAYS: readonly NoWay[] = [
  { state: "RunicWard", why: SPENDS, skills: ["Leylines", "Animus Splinters", "Conductive Runes", "Fragments Of The Past", "Bitter Dead", "Detonate Living", "Eternal March", "Frostflame Nova", "Grim Pillars", "Hollow Shell", "Rain of Blades", "Refutation", "Repulsion", "Runic Reprieve", "Skyfall", "Triskelion Cascade", "Verisium Manifestations", "Voltaic Barrier", "Wardbound Minions", "Powered by Verisium"] },
  { state: "InStealth", why: "It does not break Stealth, or it is stronger from Stealth. It does not give Stealth.", skills: ["Snipe", "Batwing Brume", "Detonate", "Ethereal Knives", "Perfect Draw", "Whispers of the Damned"] },
  { state: "InStealth", why: "The Attacks only count as being used from Stealth. The player does not enter Stealth.", skills: ["Eclipse"] },
  { state: "Ambushing", why: "It is stronger if you use it from Stealth. It does not give Stealth.", skills: ["Shadow Assault", "Batwing Brume", "Blade of Night", "Detonate", "Ethereal Knives", "Viper Strike", "Whirling Blades"] },
  { state: "BloodStance", why: NEEDS, skills: ["Cyclone", "Blade Plunge", "Perforate"] },
  { state: "SandStance", why: NEEDS, skills: ["Arctic Cyclone", "Cyclone", "Blade Plunge", "Perforate", "Worldcutter"] },
  { state: "Readied", why: "It is different or stronger from Ready Stance. It does not enter it.", skills: ["Parry", "Charged Slash", "Earthrend", "Haemorrhage", "Perforate", "Rending Dash", "Seething Metal", "Tear Through Reality"] },
  { state: "Shapeshifted", why: FOR_OTHERS, skills: ["Feral Invocation", "Spirit Vessel"] },
  { state: "Shapeshifted", why: "The player can use it in an animal form. It does not change the shape.", skills: ["Shockwave Totem"] },
  { state: "Channelling", why: "The text is about skills that are not Channelling, or it says that Channelling skills do not work with it.", skills: ["Archmage", "Align Fate", "Pyromantic Pact", "Idle Hands", "Abyssal Apparition", "Ancestral Warrior Totem", "Animus Splinters"] },
  { state: "Channelling", why: NEEDS, skills: ["Cast while Channelling", "Shield Throw"] },
  { state: "SpellEchoed", why: "Afterimages Echo a Strike, and not a Spell.", skills: ["Echoing Strikes"] },
  { state: "Pierced", why: CANNOT, skills: ["Electrocuting Arrow", "Lightning Spear"] },
  { state: "ProjectilesFork", why: CANNOT, skills: ["Cluster Grenade", "Explosive Grenade", "Flash Grenade", "Gas Grenade", "Oil Grenade", "Grenade", "Sulphite Grenade", "Cluster Trap", "Soaring Midnight", "Glacial Lance", "Lightning Spear", "Shield Throw", "Voltaic Grenade"] },
  { state: "Empowered", why: CANNOT, skills: ["Resonating Shield"] },
  { state: "Empowered", why: "It Empowers only Spells, and the state is about Empowered Attacks.", skills: ["Unleash", "Align Fate", "Triskelion Cascade", "His Dark Horizon", "Mana Battery", "Mana Tempest"] },
  { state: "Empowered", why: "It is a Warcry, but its text Empowers nothing.", skills: ["Lunar Blessing"] },
  { state: "Empowered", why: "Only the skill type says that it Empowers a skill. The text does not say it, so it is an open point.", skills: ["Rain of Blades", "Slicing Winds"] },
  { state: "Empowered", why: FOR_OTHERS, skills: ["Raise Zombie"] },
  { state: "AncestrallyBoosted", why: CANNOT, skills: ["Elemental Siphon", "Gathering Storm", "Siphoning Strike", "Blood Hunt", "Disengage", "Tasalio's Charge"] },
  { state: "AncestrallyBoosted", why: "It uses an Ancestral Boost of a different skill. It does not give one.", skills: ["Tempest Bell", "Spirit of Ngamahu"] },
  { state: "DivineFragment", why: SPENDS, skills: ["Righteous Descent"] },
  { state: "EnduranceCharge", why: SPENDS, skills: ["Ancestral Cry", "Charge Regulation", "Fortifying Cry", "Arctic Howl", "Ancestral Warrior Totem", "Ferocious Roar", "Infernal Cry", "Intimidate", "Seismic Cry", "Spell Totem", "Crater"] },
  { state: "PowerCharge", why: SPENDS, skills: ["Hollow Form", "Bonestorm", "Charge Regulation", "Oil Barrage", "Pinnacle of Power", "Abyssal Apparition", "Flame Breath", "Charged Staff", "Falling Thunder", "Flicker Strike", "Raise Zombie", "Rend", "Spell Totem", "Moonbeams"] },
  { state: "FrenzyCharge", why: SPENDS, skills: ["Charge Regulation", "Explosive Spear", "Ice-Tipped Arrows", "Spear Throw", "Storm Lance", "Whirlwind Lance", "Wind Serpent's Fury", "Barrage", "Bloodied Blade", "Echoing Strikes", "Eviscerate", "Glacial Lance", "Gladiator's Prowess", "Lightning Spear", "Rain of Arrows", "Sand Scour", "Slicing Winds", "Spiral Volley"] },
  { state: "HaveRage", why: SPENDS, skills: ["Berserk", "Lunar Blessing", "Flame Breath", "Rampage", "Blood Rage", "Furious Slam", "Molten Crash"] },
  { state: "HaveRage", why: "It needs Glory, and only Rage at maximum Rage gives it. So the build already has Rage from a different source.", skills: ["Walking Calamity"] },
  { state: "HaveRage", why: FOR_OTHERS, skills: ["Skeletal Reaver"] },
  { state: "Remnant", why: NEEDS, skills: ["Explosive Transmutation", "Blood Reservoir"] },
  { state: "LeechingLife", why: FOR_OTHERS, skills: ["Wild Protector"] },
  { state: "LeechingLife", why: "It changes the Leech that a different thing gives.", skills: ["Feasting Blade"] },
  { state: "HaveThorns", why: "Changes to Thorns damage apply to it, or it deals the Thorns damage that you have. It gives no Thorns damage.", skills: ["Briarpatch", "Runic Tempering", "Trail of Caltrops"] },
  { state: "HaveTotem", why: NEEDS, skills: ["Ancestral Spirits"] },
  { state: "HaveMinion", why: "It uses, changes or kills a Minion of a different skill, or it only names Minions.", skills: ["Covenant of Beidat", "Covenant of K'Tash", "Detonate Minion", "Grim Feast", "Holyflame Link", "Sacrifice", "Lunar Blessing", "Abyssal Pact", "Animus Splinters", "Bunkerbuster", "Cast on Minion Death", "Contagion", "Dark Pact", "Eternal March", "Spirits of Solerai", "Spirit of Ngamahu"] },
  { state: "CompanionInPresence", why: NOT_SETTLED, skills: ["Hydra Familiar", "His Grave Command"] },
  { state: "BannerPlanted", why: "It changes the Banners that you place with a different skill.", skills: ["Ezomyte Standard", "Kalguuran Standard", "Karui Standard", "Maraketh Standard", "Vaal Standard", "Enduring Legacy"] },
  { state: "ConsumedCorpse", why: "It uses, transforms or destroys a Corpse. The text does not say that it Consumes the Corpse. It is an open point.", skills: ["Ritual Sacrifice", "Unearth", "Bitter Dead", "Detonate Dead", "Herald of the Royal Queen"] },
  { state: "ConsumedCorpse", why: "It does not Consume a Corpse. It only does something at one, or it changes what other skills do.", skills: ["Elemental Sundering", "Sacrifice", "Blade Vortex", "Contagion", "Detonate Living", "Infernal Cry", "Maligaro's Extraction"] },
  { state: "ConsumedBleeding", why: "It consumes a different thing. The skill inflicts Bleeding.", skills: ["Bleeding Concoction", "Bloodied Blade", "Gladiator's Prowess"] },
  { state: "enemy:NecroticPoison", why: "It Spreads only the Poison that is not Necrotic.", skills: ["Cobra Lash"] },
  { state: "enemy:Electrocuted", why: NEEDS, skills: ["Moment of Vulnerability", "Combat Frenzy", "Shockchain Arrow"] },
  { state: "enemy:Electrocuted", why: "It helps the buildup of a different skill. It has no buildup of its own.", skills: ["Stormhunt", "Voltaic Mark", "Assassin's Mark"] },
  { state: "enemy:Electrocuted", why: "Only the blades from an Electrified Impale do it. Only Electrocution Trap makes such an Impale, and it is a way itself.", skills: ["Blade Vortex", "Maligaro's Extraction"] },
  { state: "enemy:Pinned", why: NEEDS, skills: ["Combat Frenzy", "Assassin's Mark", "Bunkerbuster", "Eternal Screams"] },
  { state: "enemy:Pinned", why: CANNOT, skills: ["Bone Shrapnel"] },
  { state: "enemy:Immobilised", why: NEEDS, skills: ["Remnants of Kalguur", "Assassin's Mark"] },
  { state: "enemy:Dazed", why: CANNOT, skills: ["Vaulting Impact"] },
  { state: "enemy:Blinded", why: "The enemies are only affected as if they were Blinded.", skills: ["Into The Shadows"] },
  { state: "enemy:Blinded", why: "The game text has the mark DNT-UNUSED, so it is not a text of the current game.", skills: ["His Dark Horizon"] },
  { state: "OnChilledGround", why: "The game text has the mark DNT-UNUSED, so it is not a text of the current game.", skills: ["His Dark Horizon"] },
  { state: "enemy:Hindered", why: "It Hinders only a Rare monster of one type that you capture.", skills: ["Primal Avatar", "Tame Beast", "His Grave Command"] },
  { state: "enemy:Slowed", why: OTHER, skills: ["Ball Lightning", "Rhoa Mount"] },
  { state: "enemy:Impaled", why: CANNOT, skills: ["Batwing Brume", "Maligaro's Extraction"] },
  { state: "enemy:Impaled", why: "It Extracts or changes the Impales of a different skill.", skills: ["Blade Vortex", "Electrocution Trap", "Eternal Screams", "Freezing Trap", "Jagged Edge"] },
  { state: "enemy:Impaled", why: "It Impales a Skeleton of yours, and not an enemy.", skills: ["Bone Offering"] },
  { state: "enemy:Cursed", why: SOCKETED, skills: ["Hand of Chayula", "Blasphemy", "Curse on Block", "Ezomyte Standard"] },
  { state: "enemy:Cursed", why: NEEDS, skills: ["Chayula's Grasp", "Coiling Bolts", "Contagion", "Hexblast"] },
  { state: "enemy:Cursed", why: "It removes Curses from you.", skills: ["Time of Need"] },
  { state: "enemy:Marked", why: SOCKETED, skills: ["Called Shots", "Hand of Chayula"] },
  { state: "enemy:Marked", why: NEEDS, skills: ["Cross Slash", "Curtain Call"] },
  { state: "enemy:Marked", why: OTHER, skills: ["Profane Ritual", "Lunar Blessing", "Summon Squire", "Bloodied Blade", "Kalguuran Standard", "Gladiator's Prowess", "Infernal Step", "Rhoa Mount", "Sand Scour"] },
  { state: "BreakArmour", why: NEEDS, skills: ["High Velocity Rounds", "Scavenged Plating", "Shard Scavenger", "Leap Slam", "Sunder"] },
  { state: "CullingStrike", why: "It uses the threshold to destroy the enemy. The text does not say that it Culls.", skills: ["Lightning Warp", "His Vile Intrusion", "Devour"] },
  { state: "CullingStrike", why: "You can Cull the bells of the skill. The skill has no Culling Strike.", skills: ["Hollow Focus"] },
  { state: "Knockback", why: CANNOT, skills: ["Glacial Cascade"] },
  { state: "Knockback", why: "The player cannot be Knocked Back. The text is not about an enemy.", skills: ["Cyclone"] },
  { state: "Knockback", why: NEEDS, skills: ["Molten Forge", "Tempest Bell"] },
  { state: "JaggedGround", why: CANNOT, skills: ["Shockwave Totem"] },
  { state: "BloodGround", why: NEEDS, skills: ["Cyclone"] },
  { state: "OnIgnitedGround", why: NEEDS, skills: ["Oil Grenade"] },
  { state: "BuriedBlade", why: NEEDS, skills: ["Charged Slash", "Seething Metal"] },
  { state: "BuriedBlade", why: "It is the blade itself. A different skill Triggers it, and that skill is the way.", skills: ["Buried Blade"] },
  { state: "HasBlock", why: "It Blocks, but it gives no Chance to Block, and the state has both meanings. The state BlockedRecently or a Shield covers it. It is an open point.", skills: ["Redirection", "Resonating Shield", "Raise Shield", "Kinetic Overload", "Perfect Draw", "Refutation", "Runic Reprieve", "Shield Charge"] },
  { state: "HasBlock", why: "It increases the Chance to Block that a Shield gives, or it does something when you Block.", skills: ["Magma Barrier", "Curse on Block", "Cast on Block"] },
  { state: "HasBlock", why: "A Shade takes the Hit. The player does not Block it.", skills: ["Duplicity"] },
  { state: "BlockedRecently", why: "It needs a Shield, and a Shield is already a way.", skills: ["Magma Barrier", "Resonating Shield", "Raise Shield", "Shield Charge"] },
  { state: "BlockedRecently", why: NEEDS, skills: ["Curse on Block", "Cast on Block"] },
  { state: "BlockedRecently", why: "A Shade takes the Hit. The player does not Block it.", skills: ["Duplicity"] },
  { state: "Parry", why: "It does something with a Parry or with the Parried Debuff of a different skill.", skills: ["Arcane Parry", "Fangs of Frost", "Bloodied Blade", "Disengage", "Engage", "Gladiator's Prowess", "Shield Throw"] },
  { state: "Parry", why: "It inflicts the Parried Debuff. No text says if this is a Parry. It is an open point.", skills: ["Redirection", "Perfect Draw", "Refutation"] },
  { state: "enemy:Parried", why: "It does something with a Parry or with the Parried Debuff of a different skill.", skills: ["Arcane Parry", "Fangs of Frost", "Bloodied Blade", "Disengage", "Engage", "Gladiator's Prowess", "Shield Throw"] },
];
