// Tags, keywords and link marks (phase 2A, task T3).
// Everything here is a pure function of its input. It has no weights and no interaction rules (D-036).

/** The class of a tag. A hand-written map gives it. The data has no such field. */
export type TagClass = "mechanic" | "attribute" | "internal" | "kind-marker";

/**
 * The class of each key in gem_tags.json (72 keys at the pinned commit). Hand-written from the data.
 * - attribute: the tag names an attribute (strength, dexterity, intelligence). The data does not say more, so the code does not read it as a rule.
 * - internal: a flag for the game engine or a data marker. It has no meaning for a player.
 * - kind-marker: the tag says which kind of gem it is, not what the gem does.
 * - mechanic: the rest. A skill type, a damage type, a weapon, a delivery or a play style.
 * "spirit" is not a key in gem_tags.json, so it has no entry. A tag with no entry here shows in the gap report.
 */
export const TAG_CLASS: Readonly<Record<string, TagClass>> = {
  // attribute
  strength: "attribute",
  dexterity: "attribute",
  intelligence: "attribute",
  // internal
  grants_active_skill: "internal",
  low_max_level: "internal",
  awakened: "internal",
  // kind-marker
  support: "kind-marker",
  meta: "kind-marker",
  lineage: "kind-marker",
  exceptional: "kind-marker",
  // mechanic
  fire: "mechanic",
  cold: "mechanic",
  lightning: "mechanic",
  chaos: "mechanic",
  physical: "mechanic",
  spell: "mechanic",
  attack: "mechanic",
  projectile: "mechanic",
  bow: "mechanic",
  sword: "mechanic",
  crossbow: "mechanic",
  melee: "mechanic",
  minion: "mechanic",
  aura: "mechanic",
  area: "mechanic",
  duration: "mechanic",
  curse: "mechanic",
  chaining: "mechanic",
  totem: "mechanic",
  trap: "mechanic",
  cast: "mechanic",
  vaal: "mechanic",
  trigger: "mechanic",
  warcry: "mechanic",
  channelling: "mechanic",
  herald: "mechanic",
  travel: "mechanic",
  strike: "mechanic",
  nova: "mechanic",
  banner: "mechanic",
  slam: "mechanic",
  mark: "mechanic",
  orb: "mechanic",
  link: "mechanic",
  shapeshift: "mechanic",
  bear: "mechanic",
  wolf: "mechanic",
  wyvern: "mechanic",
  detonator: "mechanic",
  buff: "mechanic",
  persistent: "mechanic",
  ammunition: "mechanic",
  sustained: "mechanic",
  payoff: "mechanic",
  grenade: "mechanic",
  command: "mechanic",
  remnant: "mechanic",
  stages: "mechanic",
  conditional: "mechanic",
  companion: "mechanic",
  hazard: "mechanic",
  repeatable: "mechanic",
  merging: "mechanic",
  invocation: "mechanic",
  plant: "mechanic",
  wind: "mechanic",
  storm: "mechanic",
  undead: "mechanic",
  bone: "mechanic",
  fragment: "mechanic",
  pack: "mechanic",
  active_blocking: "mechanic",
};

export type KeywordClass = "mechanic" | "non-mechanic" | "empty";

/** One link mark in text: [Key] or [Key|Display]. */
export interface LinkMark {
  /** The keyword key, exact. */
  key: string;
  /** The text after the bar, or null when the mark has none. */
  display: string | null;
}

/**
 * A mark has a key and an optional display text. The key has letters, digits, "_", "'" and "-".
 * Other bracket text (for example a number) is not a mark.
 */
const MARK_RE = /\[([A-Za-z][A-Za-z0-9_'-]*)(?:\|([^[\]]*))?\]/g;

export function parseMarks(text: string): LinkMark[] {
  const out: LinkMark[] = [];
  for (const m of text.matchAll(MARK_RE)) out.push({ key: m[1]!, display: m[2] ?? null });
  return out;
}

/**
 * Remove formatting codes from keyword text. Line breaks become "\n".
 * Codes: <<Name>> (a tag), and <code>{text} wrappers such as <rgb(1,2,3)>{text}, <italic>{text}, <font:'x'>{text}.
 * The text inside the wrappers stays. Link marks stay.
 */
export function cleanFormatting(raw: string): string {
  let s = raw.replace(/\r\n?/g, "\n").replace(/<<[^<>]*>>/g, "");
  for (;;) {
    const next = s.replace(/<[^<>{}\n]*>\{([^{}]*)\}/g, "$1");
    if (next === s) break;
    s = next;
  }
  return s.trim();
}

// ---- Keyword class rules ----

/**
 * Key patterns for keywords that are not game mechanics for a build: maps, atlas, league content,
 * monster modifiers, currency, item bases, keys and one-off encounters. First match wins.
 * Each rule has a name. The name goes in `classRule` of the keyword object.
 */
export const NON_MECHANIC_PATTERNS: readonly { name: string; re: RegExp }[] = [
  { name: "monster-modifier", re: /^Monster/ },
  { name: "unique-item-or-encounter", re: /^Unique/ },
  { name: "league-or-endgame", re: /^(Abyss|Breach|Citadel|Conquerors|Contains|Delirious|Delirium|Endgame|Expedition|Genesis|Incursion|Obelisk|Pinnacle|Precursor|Realmgate|Reliquary|Ritual|Runic|Sanctum|Ultimatum|Verisium|Wildwood)/ },
  { name: "possession-event", re: /PossessedPlayer$|^SpiritPossessed$|^SpiritTouched$/ },
  { name: "map-or-atlas", re: /Map|^Atlas/ },
  { name: "currency-or-craft-item", re: /^(?!Orb$).*Orb(?![a-z])|Currency|Augment|Omen|Essence|Catalyst|Fragment(?=ed)|.Fragment$|Mirror/ },
  { name: "item-base", re: /(Amulet|Ring|Belt)$/ },
  { name: "monster-rune", re: /.Rune$/ },
  { name: "key-item", re: /Key(?!stone)|Key\d/ },
  { name: "shrine-or-strongbox", re: /Shrine|Strongbox/ },
  { name: "item-quality", re: /^JewelleryQuality/ },
];

/** Single ids, picked by hand from keywords.json. They are not mechanics for a build. */
export const NON_MECHANIC_IDS: ReadonlySet<string> = new Set([
  "AccountBound",
  "AdditionalRareMonster",
  "AncientBlooms",
  "BaseType",
  "BeidatBuff",
  "Biome",
  "BlackVenomImpale",
  "BloodGladiator",
  "BloodHarvest",
  "BlueFlamesOfChayula",
  "BrokenFace",
  "ChayulasTeachings",
  "Checkpoint",
  "CheckpointMaps",
  "Chronobuff",
  "CoalescedCorruption",
  "CopperCitadel",
  "CorruptedBoss",
  "CorruptedMonster",
  "CorruptedNexus",
  "CorruptedPrecursorBeacon",
  "DistilledEmotion",
  "DistilledEmotionAncient",
  "ExtraContent",
  "FlamesOfChayula",
  "Historic",
  "Logbook",
  "LoreweaveRecipeBook",
  "MasterGladiator",
  "Missions",
  "NaturalSpawn",
  "PurpleFlamesOfChayula",
  "QuestItem",
  "RedFlamesOfChayula",
  "RemnantBonusReward",
  "RiteOfPassage",
  "RogueExile",
  "RogueExileHuntingGrounds",
  "SandGladiator",
  "SekhemaKeys",
  "Tablet",
  "Test",
  "TheBurningMonolith",
  "VampiricAzmeriSpirit",
  "VampiricSandDisks",
  "Waypoint",
  "Waystone",
  "Wells",
]);

export interface KeywordClassResult {
  class: KeywordClass;
  /** The name of the rule that gave the class. */
  rule: string;
}

/**
 * The class rule. It is deterministic and uses only the id, the term and the definition. First match wins.
 * 1. Term and definition are both empty: class "empty".
 * 2. The term starts with "[DNT": non-mechanic (unused test entry).
 * 3. The definition is empty (term only): non-mechanic. A label has no mechanic text. Unknown is not mechanic.
 * 4. The id matches a pattern in NON_MECHANIC_PATTERNS or is in NON_MECHANIC_IDS: non-mechanic.
 * 5. Otherwise: mechanic ("default-mechanic"). The gap report lists the weak cases (see isUncertain).
 */
export function classifyKeyword(id: string, term: string, definition: string): KeywordClassResult {
  if (term === "" && definition === "") return { class: "empty", rule: "empty-term-and-definition" };
  if (term.startsWith("[DNT")) return { class: "non-mechanic", rule: "dnt-unused" };
  if (definition === "") return { class: "non-mechanic", rule: "term-only" };
  for (const p of NON_MECHANIC_PATTERNS) if (p.re.test(id)) return { class: "non-mechanic", rule: `pattern:${p.name}` };
  if (NON_MECHANIC_IDS.has(id)) return { class: "non-mechanic", rule: "listed-id" };
  return { class: "mechanic", rule: "default-mechanic" };
}

/**
 * A class is uncertain when the evidence is weak:
 * - "mechanic" by default, but no tag, skill text, support text or stat text names the keyword,
 *   and the definition of no gem-used keyword names it either; or
 * - "non-mechanic" by pattern or list, but gem data names the keyword.
 * `usedByGems` is true when a tag display mark or gem text names the keyword.
 * `namedByUsedKeyword` is true when the definition of a keyword with usedByGems true names it.
 */
export function isUncertain(result: KeywordClassResult, usedByGems: boolean, namedByUsedKeyword: boolean): boolean {
  if (result.class === "mechanic") return !usedByGems && !namedByUsedKeyword;
  if (result.class === "non-mechanic" && (result.rule.startsWith("pattern:") || result.rule === "listed-id")) return usedByGems;
  return false;
}
