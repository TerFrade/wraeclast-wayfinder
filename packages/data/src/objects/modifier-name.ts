// The name rule of the phase 2C modifier objects. Pure functions: no file access, no state.
// The rule reads one English template and gives a name core, a kind and a qualifier.
// See docs/data/MODIFIERS_2C_OBJECTS.md for the rule in words.

/** Version of the name rule. Change it when the rule changes. */
export const MODIFIER_NAME_RULE = "2c.name.5";

/**
 * A core alias: the rule turns one name core into another when it makes the core.
 * evidenceLevel owner-direction: the owner decided it. Nobody checked it in the game.
 * The table has one entry. A new entry needs an owner decision.
 */
export interface CoreAlias {
  /** The folded name core in the data. */
  from: string;
  /** The folded name core that the rule gives. */
  to: string;
  evidenceLevel: "owner-direction";
  verifiedInGame: false;
  /** The decision ID in docs/DECISIONS.md. */
  decision: string;
}

export const CORE_ALIASES: readonly CoreAlias[] = [
  { from: "critical strike chance", to: "critical hit chance", evidenceLevel: "owner-direction", verifiedInGame: false, decision: "D-046" },
];

/** The alias of a folded core. null when the core has no alias. */
export function findCoreAlias(core: string): CoreAlias | null {
  return CORE_ALIASES.find((a) => a.from === core) ?? null;
}

/** The words of a folded core with a capital letter at the start of each word. */
function titleCase(core: string): string {
  return core
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * The kind of a stat entry. INC: "increased". MORE: "more". FLAT: "to" or "additional" (an added amount).
 * CHANCE: "chance to ..." (a chance of an event, for example "{0}% chance to Freeze").
 */
export type StatKind = "INC" | "MORE" | "FLAT" | "CHANCE";

/** Why the rule cannot cut a template to a name core. */
export type ReduceFailure = "multi-stat" | "no-slot" | "multi-slot" | "other-form";

/**
 * The trigger of a stat: the event that the text names with the words "on" or "when".
 * on-hit: "on Hit" and its compound forms ("on Critical Hit", "on Hit with Attacks").
 * when-hit: "when Hit" (you are hit).
 * on-kill, on-block, on-death: the "on Kill", "on Block" and "on Death" forms.
 * other: the text has an event clause that is not one of the forms above (for example "when you Block", "when you Kill an Enemy").
 * unspecified: the text has no trigger clause after the name core. The rule does not read a clause before the value slot.
 * So "When you Kill a Rare Monster, {0}% chance to ..." is "unspecified", and the clause is in the qualifier.
 * The rule never turns "unspecified" into on-hit by a guess.
 */
export const TRIGGERS = ["on-hit", "when-hit", "on-kill", "on-block", "on-death", "other", "unspecified"] as const;
export type Trigger = (typeof TRIGGERS)[number];

/**
 * The direction of a stat entry. The template wording gives it. The stat ID never gives it.
 * increase: the words "increased", "more", "to", "additional" and "chance to". decrease: the words "reduced" and "less".
 */
export type Direction = "increase" | "decrease";

export interface Reduced {
  ok: true;
  kind: StatKind;
  /** The direction of the template wording. */
  direction: Direction;
  /** The name core, folded (see foldName). */
  core: string;
  /** The name core with the case of the template. */
  display: string;
  /** The extra words that make the stat scoped. null when the stat is not scoped. */
  qualifier: string | null;
  /** The core before the alias. null when the core did not use an alias. */
  aliasFrom: string | null;
  /** The rule that made the result. */
  rule: "quantifier" | "chain-count" | "chance-to";
  /** The trigger of the text. "unspecified" when the text has no trigger clause after the name core. */
  trigger: Trigger;
  /** The words of the extra clauses, as plain lower-case words. [] when the trigger is "unspecified". */
  conditions: string[];
}

export interface NotReduced {
  ok: false;
  failure: ReduceFailure;
}

/** A value slot of a PoB template, for example {0} or {0:+d}. */
const SLOT = /\{(\d*)(?::[^}]*)?\}/g;
const MARK_WITH_DISPLAY = /\[([^\]|]*)\|([^\]]*)\]/g;
const MARK_PLAIN = /\[([^\]|]*)\]/g;

/** Replace [Key|Display] with Display and [Key] with Key. */
export function stripMarkup(text: string): string {
  return text.replace(MARK_WITH_DISPLAY, "$2").replace(MARK_PLAIN, "$1");
}

/** A template with no markup, no line breaks and single spaces. The value slots stay. */
export function cleanTemplate(raw: string): string {
  return stripMarkup(raw).replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
}

/** Fold a name: lower case, single spaces, no space at the ends. */
export function foldName(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The words that start a qualifier inside a phrase. "Attack Speed per 10 Devotion" has the qualifier "per 10 Devotion".
 * The list leaves out "of", "to" and "over", because "Area of Effect" and "Damage over Time" are names.
 */
const QUALIFIER_START = /\s(?:per|with|while|during|when|if|for|from|against|after|within|on)\s/i;

/** The quantifier words after the value slot, and the kind that each word gives. */
const QUANTIFIER = /^%?\s+(increased|reduced|more|less|additional|to)\s+(.+)$/i;
const KIND_OF_WORD: Readonly<Record<string, StatKind>> = {
  increased: "INC",
  reduced: "INC",
  more: "MORE",
  less: "MORE",
  additional: "FLAT",
  to: "FLAT",
};
const DIRECTION_OF_WORD: Readonly<Record<string, Direction>> = {
  increased: "increase",
  reduced: "decrease",
  more: "increase",
  less: "decrease",
  additional: "increase",
  to: "increase",
};
/** The word "additional" can stand before a second quantifier ("{0}% additional increased Physical damage taken"). The second word is the quantifier. */
const ADDITIONAL_THEN_QUANTIFIER = /^(increased|reduced|more|less)\s+(.+)$/i;

/**
 * The chain count form: "Skills Chain {0:+d} times", "Arrows Chain {0:+d} times", "Chain {0:d} additional Time".
 * The slot is already "#". The subject is the text before "Chain". The subject "Skills" means all skills, so it is no qualifier.
 * This is the only filter for the word "Chain". The text "Supported by Level {0} Chain" and every "Temporal Chains" text do not end with "times", so they never match.
 */
const CHAIN_COUNT = /^(?:(.+?) )?Chains? \+?# (?:additional )?times?$/i;
const CHAIN_ALL_SUBJECT = "skills";

/**
 * The chance form: the text right after the slot is "% chance to " and then the event.
 * Examples: "{0}% chance to Freeze" and "Hits have {0}% chance to Freeze".
 * The word "increased" is not in this form, so "{0}% increased Chance to Block" stays an INC stat (see QUANTIFIER).
 * Forms with another word after "chance" ("chance for", "chance when", "chance per") do not match.
 */
const CHANCE = /^%?\s+chance\s+to\s+(.+)$/i;
/** The words "a" and "an" before the slot belong to the sentence ("Blast Rain has a {0}% chance"). They are no qualifier. */
const ARTICLE_BEFORE_SLOT = /\s+an?$/i;
/** The start of the name core of a chance stat. The core is this text and the event, folded. */
const CHANCE_CORE_PREFIX = "chance to";

/** The slot indexes of a cleaned template, without duplicates. */
export function slotIndexes(cleaned: string): number[] {
  const set = new Set<number>();
  for (const m of cleaned.matchAll(SLOT)) set.add(m[1] === "" ? 0 : Number(m[1]));
  return [...set].sort((a, b) => a - b);
}

/** A cleaned template with each value slot written as "#". */
export function slotsToHash(cleaned: string): string {
  return cleaned.replace(SLOT, "#");
}

/**
 * Cut one cleaned template to a name core.
 * statCount is the number of stat IDs that the template entry lists. The rule does not cut a template of two or more stats.
 * The positive template is the input: the caller picks the variant without a negate handler.
 */
export function reduceTemplate(cleaned: string, statCount: number): Reduced | NotReduced {
  const r = reduceRaw(cleaned, statCount);
  if (!r.ok) return r;
  const alias = findCoreAlias(r.core);
  if (alias === null) return { ...r, aliasFrom: null };
  return { ...r, core: alias.to, display: titleCase(alias.to), aliasFrom: alias.from };
}

type RawReduced = Omit<Reduced, "aliasFrom">;

function reduceRaw(cleaned: string, statCount: number): RawReduced | NotReduced {
  if (statCount !== 1) return { ok: false, failure: "multi-stat" };
  const slots = slotIndexes(cleaned);
  if (slots.length === 0) return { ok: false, failure: "no-slot" };
  if (slots.length > 1) return { ok: false, failure: "multi-slot" };

  const hashed = slotsToHash(cleaned);
  const chain = CHAIN_COUNT.exec(hashed);
  if (chain !== null) {
    const subject = (chain[1] ?? "").trim();
    const qualifier = subject === "" || subject.toLowerCase() === CHAIN_ALL_SUBJECT ? null : subject;
    return { ok: true, kind: "FLAT", direction: "increase", core: "chain", display: "Chain", qualifier, rule: "chain-count", trigger: "unspecified", conditions: [] };
  }

  const m = new RegExp(SLOT.source).exec(cleaned)!;
  const before = cleaned.slice(0, m.index).replace(/\+$/, "").trim();
  const after = cleaned.slice(m.index + m[0].length);
  const ch = CHANCE.exec(after);
  if (ch !== null) return reduceChance(before.replace(ARTICLE_BEFORE_SLOT, ""), ch[1]!);
  const q = QUANTIFIER.exec(after);
  if (q === null) return { ok: false, failure: "other-form" };
  let word = q[1]!.toLowerCase();
  let rest = q[2]!;
  const second = word === "additional" ? ADDITIONAL_THEN_QUANTIFIER.exec(rest) : null;
  if (second !== null) {
    word = second[1]!.toLowerCase();
    rest = second[2]!;
  }
  const kind = KIND_OF_WORD[word]!;
  const phrase = rest.replace(/[.:;,]+$/, "").trim();
  if (phrase === "" || /^[#{\d]/.test(phrase)) return { ok: false, failure: "other-form" };

  const { display, suffix } = cutPhrase(phrase);
  const tr = analyseSuffix(suffix);
  const parts = [before === "" ? null : before, tr.plainOnHit ? null : suffix].filter((x): x is string => x !== null);
  return { ok: true, kind, direction: DIRECTION_OF_WORD[word]!, core: foldName(display), display, qualifier: parts.length === 0 ? null : parts.join("; "), rule: "quantifier", trigger: tr.trigger, conditions: tr.conditions };
}

/**
 * Cut the chance form to a name core. The event is the text after "chance to".
 * The words that start a qualifier cut the event (the same list as for the other kinds).
 * "{0}% chance to gain a Frenzy Charge on Kill" has the core "chance to gain a frenzy charge" and the qualifier "on Kill".
 * The core keeps the words of the data. It has no alias: "chance to Freeze" does not become "freeze chance".
 */
function reduceChance(before: string, event: string): RawReduced | NotReduced {
  const phrase = event.replace(/[.:;,]+$/, "").trim();
  if (phrase === "" || /^[#{\d]/.test(phrase)) return { ok: false, failure: "other-form" };
  const { display, suffix } = cutPhrase(phrase);
  const tr = analyseSuffix(suffix);
  const parts = [before === "" ? null : before, tr.plainOnHit ? null : suffix].filter((x): x is string => x !== null);
  const text = `${CHANCE_CORE_PREFIX} ${display}`;
  return {
    ok: true,
    kind: "CHANCE",
    direction: "increase",
    core: foldName(text),
    display: text.charAt(0).toUpperCase() + text.slice(1),
    qualifier: parts.length === 0 ? null : parts.join("; "),
    rule: "chance-to",
    trigger: tr.trigger,
    conditions: tr.conditions,
  };
}

/**
 * Cut a phrase at the first qualifier word.
 * display is the name part.
 * suffix is the text from the qualifier word on.
 * suffix is null when the phrase has no such word.
 */
function cutPhrase(phrase: string): { display: string; suffix: string | null } {
  const cut = QUALIFIER_START.exec(phrase);
  if (cut !== null && cut.index > 0) return { display: phrase.slice(0, cut.index).trim(), suffix: phrase.slice(cut.index).trim() };
  return { display: phrase, suffix: null };
}

// ---- The trigger ----

/** The suffix splits into pieces at each qualifier word and at each comma. "for 4 seconds on Hit" gives "for 4 seconds" and "on Hit". */
const PIECE_SPLIT = /,\s*|\s+(?=(?:per|with|while|during|when|if|for|from|against|after|within|on)\s)/i;
const WORD_FOLD: Readonly<Record<string, string>> = { attacks: "attack", spells: "spell", weapons: "weapon" };

/** One condition word list entry: lower case, no leading "with" or "by", no article at the start, plain singular nouns, "critical hit" as "crit". */
function foldCondition(text: string): string {
  const t = text
    .toLowerCase()
    .replace(/[.:;,]+$/, "")
    .trim()
    .replace(/^(?:with|by)\s+/, "")
    .replace(/^(?:an?|the)\s+/, "")
    .replace(/\bcritical\s+(?:hit|strike)s?\b/g, "crit")
    .replace(/from-(an?)-hit/g, "from $1 hit");
  return t
    .split(" ")
    .map((w) => WORD_FOLD[w] ?? w)
    .join(" ")
    .trim();
}

/** The leading words before the event word ("melee", "melee weapon") as one condition. [] when none. */
function modifierWords(words: string): string[] {
  const w = words.trim();
  return w === "" ? [] : [w];
}

const ON_HIT = /^((?:(?:melee|weapon|spell|attack|ranged)\s+)*)(critical\s+(?:hit|strike)|hit)\b\s*(.*)$/;
const ON_TARGETS_HIT = /^targets you (critically\s+)?hit\b\s*(.*)$/;
const ON_KILL = /^(melee\s+)?(kill|killing)\b\s*(.*)$/;
const WHEN_HIT = /^when (?:hit|you are hit|you're hit|they hit you)\b\s*(.*)$/;
/** "damage from a Hit" must not split at "from". The text keeps it as one word group (see analyseSuffix). */
const DAMAGE_FROM_HIT = /\bdamage from (an? hit)\b/g;
const WHEN_TAKE_HIT = /^when you take (?:an? )?(?:(critical) hit|(\w+) damage from-an?-hit)\b\s*(.*)$/;
/** "when" clauses that name a state and no event. */
const WHEN_STATE = /^when (?:on|in)\s|^when (?:overgrown|lightning infused)\b/;
const ON_OTHER_EVENT = /^(?:use|being)\b/;

interface PieceClass {
  trigger: Exclude<Trigger, "unspecified">;
  /** The condition words that the trigger clause gives (for example "crit"). */
  words: string[];
}

/** Classify one piece. null when the piece is no trigger clause (a state, a place, "per ...", "while ..." and so on). */
function classifyPiece(piece: string): PieceClass | null {
  const tail = (t: string | undefined): string[] => {
    const f = foldCondition(t ?? "");
    return f === "" ? [] : [f];
  };
  if (piece.startsWith("on ")) {
    const rest = piece.slice(3).trim();
    let m = ON_HIT.exec(rest);
    if (m !== null) return { trigger: "on-hit", words: [...modifierWords(m[1]!), ...(m[2]!.startsWith("critical") ? ["crit"] : []), ...tail(m[3])] };
    m = ON_TARGETS_HIT.exec(rest);
    if (m !== null) return { trigger: "on-hit", words: [...(m[1] !== undefined ? ["crit"] : []), ...tail(m[2])] };
    if (/^killing blow\b/.test(rest)) return { trigger: "on-kill", words: ["killing blow"] };
    m = ON_KILL.exec(rest);
    if (m !== null) return { trigger: "on-kill", words: [...modifierWords(m[1] ?? ""), ...tail(m[3])] };
    m = /^block\b\s*(.*)$/.exec(rest);
    if (m !== null) return { trigger: "on-block", words: tail(m[1]) };
    m = /^death\b\s*(.*)$/.exec(rest);
    if (m !== null) return { trigger: "on-death", words: tail(m[1]) };
    if (ON_OTHER_EVENT.test(rest)) return { trigger: "other", words: [] };
    return null;
  }
  if (piece.startsWith("when ")) {
    let m = WHEN_HIT.exec(piece);
    if (m !== null) return { trigger: "when-hit", words: tail(m[1]) };
    m = WHEN_TAKE_HIT.exec(piece);
    if (m !== null) return { trigger: "when-hit", words: [...(m[1] !== undefined ? ["crit"] : []), ...(m[2] !== undefined ? [`${m[2]} damage`] : []), ...tail(m[3])] };
    if (WHEN_STATE.test(piece)) return null;
    return { trigger: "other", words: [] };
  }
  return null;
}

export interface TriggerInfo {
  trigger: Trigger;
  conditions: string[];
  /** true when the whole suffix is the plain words "on Hit" and nothing else. Only this form does not make a stat scoped. */
  plainOnHit: boolean;
}

/**
 * Find the trigger of a suffix (the cut text of a phrase, see cutPhrase).
 * The first piece that is a trigger clause gives the trigger. The other pieces and the words of the clause are the conditions.
 * A suffix with no trigger clause gives "unspecified" and no conditions. The rule never guesses a trigger.
 */
export function analyseSuffix(suffix: string | null): TriggerInfo {
  const none: TriggerInfo = { trigger: "unspecified", conditions: [], plainOnHit: false };
  if (suffix === null) return none;
  const pieces = suffix
    .toLowerCase()
    .replace(DAMAGE_FROM_HIT, (_m, h: string) => `damage from-${h.replace(" ", "-")}`)
    .split(PIECE_SPLIT)
    .map((x) => x.trim())
    .filter((x) => x !== "");
  for (let i = 0; i < pieces.length; i++) {
    const c = classifyPiece(pieces[i]!);
    if (c === null) continue;
    const others = pieces.filter((_, j) => j !== i).map(foldCondition);
    const conditions = (c.trigger === "other" ? pieces.map(foldCondition) : [...c.words, ...others]).filter((x) => x !== "");
    return { trigger: c.trigger, conditions, plainOnHit: c.trigger === "on-hit" && pieces.length === 1 && pieces[0] === "on hit" };
  }
  return none;
}

/** true when the name core is a defence core: it has the word "taken", for example "area damage taken". */
export function isTakenCore(core: string): boolean {
  return /(^|\s)taken(\s|$)/.test(core);
}
