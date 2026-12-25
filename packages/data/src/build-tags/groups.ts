// The nine groups of the "Preferences" menu (D-124, docs/data/BUILD_TAGS.md). A group only sorts the names. It has no effect on a score.
// Each name that the mechanic search offers is here one time, with the spelling of the search. A test gives each name without a group.

export const BUILD_TAG_GROUPS = [
  {
    name: "How you fight",
    names: [
      // The use
      "Attack", "Spell", "Melee", "Projectile", "Strike", "Slam", "AoE", "Channelling", "Nova", "Storm", "Wind", "Orb", "Trigger", "Invocation", "Conditional", "Payoff",
      "Repeatable", "Staged", "Sustained", "Persistent", "Hazard", "Detonator", "Ammunition", "Merging", "Fragment",
      "Combo", "Final Strike", "Perfect Timing", "Ambushing", "Parry", "Ready Stance", "Culling Strike", "Killing Blow", "Aftershocks", "Echoing Skills", "Cascadable Skills",
      "Remote Skills", "Empowered Skills", "Meta Gems", "Seals and Sealed Skills", "Rearming Hazards", "Detonation Time", "Eviscerate Additional Strikes",
      // The weapon
      "Dual Wielding", "Two-Handed", "Unarmed", "Unarmed Attacks", "Unarmed Damage", "Martial Weapons", "Weapon Sets", "Bow", "Crossbow", "Crossbow Reloading", "Sword", "Daggers", "Maces",
      "Quarterstaves", "Spears", "Equipment", "Equipped", "Faster than your weapon", "Slower than your weapon",
    ],
  },
  { name: "How you move", names: ["Dash", "Teleport", "Leap", "Travel", "Movement Speed", "Sprint"] },
  {
    name: "Damage and ailments",
    names: [
      "Physical", "Fire", "Cold", "Lightning", "Chaos", "Damage Types", "Elemental Damage Types", "Hit Damage", "Damage over Time", "Damage Conversion", "Damage Gained as extra X", "Explode",
      "Bleeding", "Poison", "Ignite", "Chill", "Freeze", "Shock", "Electrocution", "Elemental Ailments", "Lightning Ailments", "Damaging Ailments", "Damage Contributing to Ailments", "Spreading Ailments",
      "Aggravated Bleeding", "Ruptured Bleeding", "Blood Loss", "Corrupted Blood", "Necrotic Poison", "Compounding Ignite", "Burning", "Frozen", "Shatter", "Overkill",
      "Impale", "Electrified Impale", "Spectral Impale", "Broken Stance", "Wind Blades", "Decay", "Flammability", "Thorns",
      "Primed for Freeze", "Primed for Electrocution",
      "Elemental Ground Surfaces", "Ignited Ground", "Chilled Ground", "Shocked Ground", "Blood Ground", "Thorny Ground",
      "Freeze Buildup", "Electrocute Buildup", "Electrocution buildup", "Flammability Magnitude", "Ignite Magnitude", "Ignite duration", "Impale Magnitude", "chance to Shock",
      "Magnitude of Bleeding inflicted", "Magnitude of Bleeding you inflict", "Magnitude of Chill inflicted", "Magnitude of Poison inflicted", "Magnitude of Shock inflicted", "Magnitude of Shock you inflict",
      "Chance to inflict Bleeding", "Chance to Aggravate Bleeding", "Chance to Poison",
    ],
  },
  {
    name: "Special mechanics",
    names: [
      "Shade", "Stealth", "Darkness", "Rage", "Rage effect", "Glory", "Charges", "Power Charge", "Frenzy Charge", "Endurance Charge", "Elemental Infusions", "Elemental Surges", "Remnant", "Chance to create an additional Remnant",
      "Shapeshift", "Bear", "Werewolf", "Wyvern", "Corpses", "Sacrifice", "Sacrificial Flame", "Bone", "Plant",
      "Affinity", "Ancestral Boost", "Boosted by Blood Ground", "Buried Blade", "Earthen Formation", "Molten Fissures", "Energy", "Forged in Flame", "Heat", "Ice Crystals", "Ice Crystal Shattering", "Jade", "Ordnance", "Maximum Ordnance",
      "Phased Form", "Unbound Fury", "Valour", "Whirlwinds",
    ],
  },
  {
    name: "Helpers and effects",
    names: [
      "Minion", "Command", "Companion", "Pack", "Undead", "Temporary Minion", "Reviving Minions", "Minion Death and Killing Minions", "Allies", "Totem", "Ballista Totems", "Totem Duration", "Totem Life",
      "Trap", "Trap Limit", "Grenade", "Link", "Herald", "Aura", "Banner", "Knight Standard", "Warcry", "Warcry Duration", "Curse", "Curse Duration", "Mark", "Activating Marks", "Effect of your Mark Skills",
      "Buff", "Archon Buff", "Buff/Debuff Magnitude", "Non-Stacking Effects", "Consecrated Ground", "Effect of Consecrated Ground you create", "Presence", "Spirit", "Reservation",
    ],
  },
  {
    name: "Weaken enemies",
    names: [
      "Stun", "Heavy Stun", "Light Stun", "Stun buildup", "Primed for Stun", "Daze", "Immobilised", "Immobilisation buildup", "Primed for Immobilisation", "Pinned", "Knockback", "Knockback Distance",
      "Armour Break", "Sundered Armour", "Riven Armour", "Crushed", "Exposure", "Resistance Penetration", "Critical Weakness", "Magnitude of Critical Weakness inflicted",
      "Blind", "Chance to Blind Enemies", "Engulfed In Darkness", "Slow", "Maim", "Hinder", "Chance to Hinder Enemies", "Chance to Hinder Enemies you spread Poison to", "Chance to Crush", "Intimidate",
      "Withered", "Withering Ground", "Oil Ground", "Covered in Oil", "Covered In Ash", "Jagged Ground", "Drenched", "Faerie Fire", "Chance to inflict 1 Faerie Fire", "Parried", "Parried Debuff Magnitude",
      "Weaknesses", "Inflicting Weakness", "Revealing Weaknesses", "Debuffs", "Effect Consumption", "Dismember", "Toughness", "Monster Power", "Monster Soul Eater", "Elemental Ailment Threshold", "Freeze Threshold", "Rarity",
    ],
  },
  {
    name: "What makes you stronger",
    names: [
      "Attack Speed", "Cast Speed", "Attack and Cast Speed", "Skill Speed", "Reload speed", "Critical Hits", "Critical Hit Chance", "Critical Damage Bonus", "Accuracy", "Accuracy Rating",
      "Attack Damage", "Spell Damage", "Elemental Damage", "Cooldown", "Cooldown Recovery Rate", "Area of Effect", "Explosion Area of Effect", "Duration", "Projectile Speed", "Pierce", "Chaining", "Chaining range", "Split", "Returning",
      "Onslaught", "Tailwind", "Executioner", "Sulphite Intoxication", "Lucky", "Surpassing Chance", "Efficiency", "Limit", "Recently", "Light Radius",
    ],
  },
  {
    name: "What you build around",
    names: [
      "Grows with Life", "Grows with Mana", "Grows with Strength", "Grows with Dexterity", "Grows with your shield",
      "Attributes", "all Attributes", "Strength", "Dexterity", "Intelligence", "High Mana", "Stat Totals", "Adding to Stat Totals", "Gaining Stats from other Stats",
    ],
  },
  {
    name: "How you stay alive",
    names: [
      "Armour", "Evasion", "Evasion Rating", "Armour and Evasion Rating", "Armour, Evasion and Energy Shield", "Item Armour", "Equippable Armours", "Energy Shield", "Energy Shield Recharge", "Energy Shield Recharge Rate",
      "Block", "Blocking", "Block chance", "Chance to Block", "Shields", "Bucklers", "Targes", "Guard", "Runic Ward",
      "maximum Life", "Life Regeneration rate", "Mana Regeneration Rate", "Leech", "Life Leech", "Mana Leech", "Recoup", "speed of Recoup Effects", "Overflow", "Life Loss", "Flasks", "Charms",
      "Resistances", "Maximum Resistances", "Fire Resistance", "Cold Resistance", "Lightning Resistance", "Chaos Resistance", "Elemental Resistances", "all Elemental Resistances", "all Maximum Elemental Resistances",
      "Physical Damage taken", "Chaos Damage taken", "Stun Threshold", "Player Stun Threshold", "Player Heavy Stun",
    ],
  },
] as const;

/**
 * Keywords that the empty field of the menu also shows (D-127). No tag and no build tag is in "Weaken enemies", so without them the player
 * sees that group only in a search.
 */
export const EMPTY_FIELD_KEYWORDS = ["Stun", "Pinned", "Armour Break", "Exposure", "Blind", "Slow", "Maim", "Withered"] as const;

export type BuildTagGroupName = (typeof BUILD_TAG_GROUPS)[number]["name"];

const placeByName = new Map(BUILD_TAG_GROUPS.flatMap(({ name, names }) => names.map((item) => [item as string, name] as const)).map(([item, group], place) => [item, { group, place }] as const));

/** The group of a name of the search. undefined for a name that the search does not offer. */
export const groupOf = (name: string): BuildTagGroupName | undefined => placeByName.get(name)?.group;

/** The place of a name in the menu: the order of the groups, and of the names in a group. A name without a group is last. */
export const groupPlace = (name: string): number => placeByName.get(name)?.place ?? placeByName.size;
