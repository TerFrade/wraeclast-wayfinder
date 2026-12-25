// The game texts of one skill or support record, and the words that make a record a candidate for a reviewed list.

import { collectStatTexts } from "../objects/build.js";
import type { GrantedSkill } from "../objects/schemas.js";
import { statValues, type RawSkillEntry } from "../mechanics/ailments.js";
import { withoutLinkMarks } from "../preview/browser.js";
import type { BuildTagId } from "./definitions.js";

/** A skill or a support. Only a support has supportText. */
export interface TagRecord {
  id: string;
  displayName: string;
  grantedSkills: readonly GrantedSkill[];
  supportText?: string | null;
}

export type SkillEntries = Readonly<Record<string, unknown>>;

type WithText = { stat_text?: Record<string, string> };

/** The descriptions and the stat texts, with their link marks. Quality texts are not in them, because quality is optional. */
export function recordTexts(record: TagRecord, entries: SkillEntries): { descriptions: string[]; stats: string[] } {
  const parts = record.grantedSkills;
  return {
    descriptions: [...new Set([record.supportText ?? "", ...parts.map(({ description }) => description ?? "")])].filter((text) => text !== ""),
    stats: [...new Set(parts.flatMap(({ id }) => collectStatTexts((entries[id] ?? {}) as Record<string, unknown>).stat))],
  };
}

const plain = (text: string): string => withoutLinkMarks(text).replace(/\s+/g, " ").trim();

/** Each text as one line for a person, without link marks. */
export function plainTexts(record: TagRecord, entries: SkillEntries): string[] {
  const { descriptions, stats } = recordTexts(record, entries);
  return [...descriptions, ...stats].map(plain);
}

/** The stats that the game shows no text for, with their highest value. A stat with a text in one part of the record is not in the list. */
export function hiddenStats(record: TagRecord, entries: SkillEntries): Map<string, number> {
  const sets = record.grantedSkills.flatMap(({ id }) => ((entries[id] ?? {}) as RawSkillEntry).stat_sets ?? []);
  // One text can belong to more than one stat. Its key then has one stat ID on each line.
  const shown = new Set(sets.flatMap((statSet) => [statSet.static, ...Object.values(statSet.per_level ?? {})]).flatMap((part) => Object.entries((part as WithText | undefined)?.stat_text ?? {}).filter(([, text]) => text.trim() !== "").flatMap(([ids]) => ids.split("\n"))));
  const out = new Map<string, number>();
  for (const statSet of sets) for (const [id, value] of statValues(statSet)) if (!shown.has(id) && Number.isFinite(value) && value !== 0) out.set(id, Math.max(out.get(id) ?? -Infinity, value));
  return out;
}

/** The words that need a decision in reviewed-moves.ts and reviewed-explode.ts. A move must be in the description. An explosion can also be in a stat text. */
const WORDS = {
  "build:dash": { word: /\bdash/i, stats: false },
  "build:teleport": { word: /\b(?:teleport|blink|tak(?:e|es|ing) on the position)/i, stats: false },
  "build:leap": { word: /\b(?:leap|jump|flip|launch(?:es|ing)? yourself)/i, stats: false },
  "build:explode": { word: /explo(?:de|ding|sion|sive)/i, stats: true },
} as const;

/** The words for a stat of the player, and the words that connect an amount to it. Flasks, costs, Leech and Energy Shield have their own words in the game. */
const NOT_THE_STAT = /\bEnergy Shield|\b(?:Life|Mana)(?: and Mana)? (?:Flasks?|Costs?|Leech|Regeneration|Remnants?)\b/gi;
const GROWS = {
  "build:grows-with-life": /\blife\b/i,
  "build:grows-with-mana": /\bmana\b/i,
  "build:grows-with-strength": /\bstrength\b/i,
  "build:grows-with-dexterity": /\bdexterity\b/i,
  "build:grows-with-shield": /\bshields?\b/i,
} as const;
const AMOUNT = /\b(?:per|based|equal|proportional|scal(?:es?|ing)|consumes? your|sacrific\w*)\b|% of/i;

/** The same for the ID of a hidden stat. An ID such as "..._mana_cost_%_..." names a cost. */
const NOT_THE_STAT_ID = /energy_shield|(?:life|mana)_(?:and_mana_)?(?:flask|cost|leech|regeneration|remnant)/g;
const HIDDEN_AMOUNT = /%_(?:of|enemy|maximum|current)_|(?:^|_)per_(?!minute|second)|consumed|based_on|proportional|scal(?:es|ing)|tracks_|sacrific/;
/** The charges. Their shown texts and types need no decision (facts.ts), but a hidden stat does. */
const CHARGE_STATS = {
  "build:power-charge": /power_charge/,
  "build:frenzy-charge": /frenzy_charge/,
  "build:endurance-charge": /endurance_charge/,
} as const;

export type ReviewedTagId = keyof typeof WORDS | keyof typeof GROWS | keyof typeof CHARGE_STATS;
export const REVIEWED_TAGS = [...Object.keys(WORDS), ...Object.keys(CHARGE_STATS), ...Object.keys(GROWS)] as readonly ReviewedTagId[];

/** The hidden stats that make the record a candidate for this tag. The entry must name each one with its value. */
export function candidateStats(tagId: ReviewedTagId, record: TagRecord, entries: SkillEntries): { id: string; value: number }[] {
  if (tagId in WORDS) return [];
  const hidden = [...hiddenStats(record, entries)].map(([id, value]) => ({ id, value }));
  if (tagId in CHARGE_STATS) return hidden.filter(({ id }) => CHARGE_STATS[tagId as keyof typeof CHARGE_STATS].test(id));
  // "_" is a letter for \b, so the ID gets spaces for the word of the stat.
  const word = GROWS[tagId as keyof typeof GROWS];
  return hidden.filter(({ id }) => {
    const rest = id.replace(NOT_THE_STAT_ID, "");
    return word.test(rest.replaceAll("_", " ")) && HIDDEN_AMOUNT.test(rest);
  });
}

/** The sentences that make the record a candidate for this tag. The decision needs a person. An empty list means that the record needs none. */
export function candidateTexts(tagId: ReviewedTagId, record: TagRecord, entries: SkillEntries): string[] {
  if (tagId in CHARGE_STATS) return [];
  const { descriptions, stats } = recordTexts(record, entries);
  const sentences = (texts: readonly string[]): string[] => texts.map(plain).flatMap((text) => text.split(/(?<=\.)\s+/));
  if (tagId in WORDS) {
    const { word, stats: withStats } = WORDS[tagId as keyof typeof WORDS];
    return [...sentences(descriptions), ...(withStats ? stats.map(plain) : [])].filter((text) => word.test(text));
  }
  const word = GROWS[tagId as keyof typeof GROWS];
  return [...sentences(descriptions), ...stats.map(plain)].filter((text) => {
    const rest = text.replace(NOT_THE_STAT, "");
    return word.test(rest) && AMOUNT.test(rest);
  });
}

/** Type for the tags without a reviewed list. */
export type RuleTagId = Exclude<BuildTagId, ReviewedTagId>;

/** Words that can mean that one use Hits many times. A part with a speed value and one of these needs a decision in reviewed-speed.ts. */
export const SPEED_WORDS = /\b(?:series|repeatedly|rapid\w*|sequence|stream|torrent|barrage|twice|flurry|times|jet|combination|periodically)\b|per attack time/i;
/** Types that can mean the same: you hold the skill, or a different skill does the work. */
export const SPEED_TYPES: readonly string[] = ["Channel", "Meta"];
