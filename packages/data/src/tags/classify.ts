// Phase 2D, tag gaps: give a class to one sentence that names a keyword.
// The rules are narrow on purpose. A sentence that no rule fits is "unclear". The code never guesses "does it".

import { parseMarks } from "../objects/keywords.js";
import { splitMentions } from "../rank/mentions.js";

export const GAP_CLASSES = ["does it", "consumes or benefits", "negated", "mentions only", "unclear"] as const;
export type GapClass = (typeof GAP_CLASSES)[number];

/** A skill with more than one sentence gets the first class of this list that one of its sentences has. */
export const CLASS_ORDER: readonly GapClass[] = ["does it", "consumes or benefits", "unclear", "mentions only", "negated"];

export function strongest(classes: readonly GapClass[]): GapClass {
  return CLASS_ORDER.find((c) => classes.includes(c)) ?? "unclear";
}

/** Mark key to keyword ID, or null. */
export type KeywordOf = (markKey: string) => string | null;

const DAMAGE_TYPES = new Set(["Fire", "Cold", "Lightning", "Chaos", "Physical"]);
const ACTION_KEYWORDS = new Set(["Chain", "Trigger"]);
const GRANT_KEYWORDS = new Set(["Buff", "Aura"]);

const NEGATION_WORD = /\b(?:cannot|can't|not|no|never|without|immune)\b|\bnon-@/;
/** Another actor or another skill. A mention after one of these words is not "does it". */
const OTHER_ACTOR = /\b(?:socketed|supported|empowered|minions?|allies|linked|puppets?|companion)\b/;

const CONSUMES: readonly RegExp[] = [
  /\bconsum\w*\s+(?:(?:a|an|all|the|any|your|nearby|enemy)\s+){0,2}(?:[\w-]+\s+)?$/,
  /\bper\s+(?:(?:additional|different|nearby|enemy)\s+)?$/,
  /\bfor (?:every|each)\s+(?:[\w-]+\s+)?$/,
  /\b(?:being|detonated by an?)\s+$/,
];

const MENTION_BEFORE: readonly RegExp[] = [
  /\b(?:socketed|supported|other|your|placed|any|empowered|against|from|by)\s+(?:[\w-]+\s+)?$/,
  /\b(?:when|whenever|while|if|upon|until|after|each time|every time)\b[^,]*$/,
  /\b(?:remov\w*|resist\w*)\b[^,]*$/,
  /\badded [^,]*damage to\s+$/,
];
const MENTION_AFTER: readonly RegExp[] = [/^\s+(?:skills?|spells|targets?|enemies|resistances?|duration)\b/, /^\s+of (?:socketed|supported)\b/];

/** A verb that makes or causes a thing, then at most 4 plain words. */
const CAUSES =
  /\b(?:(?:creat|emit|releas|unleash|perform|inflict|provid|conjur|summon)(?:e|es|s|ing)?|plac(?:e|es|ing)|launch(?:es|ing)?|throw(?:s|ing)?|fires|appl(?:y|ies|ying))\s+(?:(?!(?:of|to|by|from|with|at|on|per|when|if|while|your|the socketed|socketed|supported)\b)[\w+-]+\s+){0,4}$/;

function doesDamage(before: string, after: string): boolean {
  if (/\bconvert\w*\b[^,]*\bto\s+$/.test(before) && /^\s+damage\b/.test(after)) return true;
  if (/\bgains?\s+n%? of (?:physical )?damage as (?:extra )?$/.test(before)) return true;
  if (!/^\s+damage\b/.test(after)) return false;
  return /\b(?:deals?\s+(?:n(?:\.n)?%?\s+(?:to\s+n\s+)?(?:(?:more|additional)\s+)?)?|dealing\s+)$/.test(before) || /^n to n (?:base )?(?:off hand )?$/.test(before);
}

/** The class of one mention. `before` and `after` are the plain text on each side of the mark. */
function classifyMention(keywordId: string, display: string, before: string, after: string): GapClass {
  if (CONSUMES.some((r) => r.test(before)) || /^\s+to(?:\s+it\b|,)/.test(after)) return "consumes or benefits";
  // "[Buff] grants ..." at the start of a sentence: the skill gives this buff.
  if (GRANT_KEYWORDS.has(keywordId) && /^(?:[\w-]+\s+)?$/.test(before) && /^\s+grants\b/.test(after) && !OTHER_ACTOR.test(before)) return "does it";
  if (MENTION_BEFORE.some((r) => r.test(before)) || MENTION_AFTER.some((r) => r.test(after))) return "mentions only";
  if (OTHER_ACTOR.test(before)) return "unclear";
  if (GRANT_KEYWORDS.has(keywordId) && /\bgrants?\s+(?:you\s+)?(?:an?\s+)?$/.test(before)) return "does it";
  if (ACTION_KEYWORDS.has(keywordId)) {
    const verbForm = /s$/.test(display);
    if (verbForm && /(?:^|^always |\b(?:bolts|beam|skill|and) )$/.test(before)) return "does it";
    if (/(?:^can |\b(?:beams|projectiles?|arrows|bolts|blades) (?:that |can )?|\bwill |^throw [\w ]+ to )$/.test(before)) return "does it";
  }
  if (DAMAGE_TYPES.has(keywordId) && doesDamage(before, after)) return "does it";
  // "Summons a Shapeshifting Spirit Vessel": the word describes the summoned thing, not the skill.
  if (CAUSES.test(before) && !(/ing$/.test(display) && /\b(?:summon|conjur)/.test(before))) return "does it";
  return "unclear";
}

/** The class of one sentence for one keyword. Null when the sentence does not name the keyword. */
export function classifySentence(sentence: string, keywordId: string, keywordOf: KeywordOf): GapClass | null {
  const is = (key: string): boolean => keywordOf(key) === keywordId;
  const marks = parseMarks(sentence).filter((m) => is(m.key));
  if (marks.length === 0) return null;
  const split = splitMentions(sentence);
  if (split.negated.some(is) && !split.other.some(is)) return "negated";

  // Plain text: a target mark becomes "@", another mark becomes its key, a number becomes "n".
  const displays: string[] = [];
  const plain = sentence
    .replace(/\{[^{}]*\}/g, "n")
    .replace(/\[([A-Za-z][A-Za-z0-9_'-]*)(?:\|([^[\]]*))?\]/g, (_all, key: string, display: string | undefined) => {
      if (!is(key)) return key;
      displays.push(display ?? key);
      return "@";
    })
    .replace(/\d+/g, "n")
    .replace(/\+/g, "")
    .toLowerCase();
  if (NEGATION_WORD.test(plain)) return "unclear";

  const parts = plain.split("@");
  const classes = displays.map((display, i) => {
    // Another mention of the same keyword reads as the word "it_" in the context.
    const before = parts.slice(0, i + 1).join("it_");
    const after = parts.slice(i + 1).join("it_");
    return classifyMention(keywordId, display, before, after);
  });
  return strongest(classes);
}
