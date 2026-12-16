// Look up a player word in the modifier objects. A pure function of the modifier set.
// The mapper (phase 2C, task T3) calls it. This file does not change the mapper.
//
// Rules:
// 1. The word is folded (lower case, single spaces). A word that equals the "from" core of a core alias becomes the "to" core. The result shows the alias.
// 2. A word that equals a name core gives that object, when the object has an unscoped stat (global or local).
// 3. A word that equals the name core of an object with scoped stats only gives "unresolved" with the reason "only-scoped".
// 4. A word that starts with a name core and then has the qualifier of a scoped stat of that object gives "unresolved" with the reason "scoped-phrase".
// 5. Else the result is "unresolved" with the reason "no-match".
// The lookup resolves by the exact name core only. A word never resolves to a core that only starts with the word.
// For example, "speed" does not resolve to "speed of recoup effects", and "cast" does not resolve to "cast speed".
// An unresolved result lists up to 5 cores that start with the word, as "did you mean". It is a hint. It is never a result.
// The lookup never matches inside a name core, so "chain" does not match "Temporal Chains" or "Supported by Level N Chain".

import { findCoreAlias, foldName, type CoreAlias } from "./modifier-name.js";
import type { ModifierObject, ModifierSet, ModifierStat } from "./modifier-schemas.js";

export type LookupUnresolvedReason = "empty-word" | "no-match" | "only-scoped" | "scoped-phrase";

/** The most cores that an unresolved result lists as "did you mean". */
export const DID_YOU_MEAN_MAX = 5;

export type LookupResult =
  | {
      status: "resolved";
      word: string;
      modifier: ModifierObject;
      /** The global and local stats of the object. */
      unscopedStats: ModifierStat[];
      scopedCount: number;
      /** The core alias that the lookup used. null when the word is the core itself. */
      alias: CoreAlias | null;
    }
  | {
      status: "unresolved";
      word: string;
      reason: LookupUnresolvedReason;
      detail: string;
      modifierId: string | null;
      /** The core alias that the lookup used. null when none. */
      alias: CoreAlias | null;
      /** Up to DID_YOU_MEAN_MAX name cores that start with the word and have an unscoped stat. Sorted. A hint only. */
      didYouMean: string[];
    };

function unscoped(m: ModifierObject): ModifierStat[] {
  return m.stats.filter((s) => s.scope !== "scoped");
}

/** The cores that start with the word (at a word boundary) and have an unscoped stat. */
function startingWith(set: ModifierSet, w: string): string[] {
  return set.modifiers.filter((m) => m.core.startsWith(w + " ") && unscoped(m).length > 0).map((m) => m.core);
}

function hintText(all: string[]): string {
  if (all.length === 0) return "";
  const shown = all.slice(0, DID_YOU_MEAN_MAX).join(", ");
  const more = all.length > DID_YOU_MEAN_MAX ? ` (${all.length - DID_YOU_MEAN_MAX} more)` : "";
  return ` Did you mean: ${shown}${more}? This is a hint. The lookup does not resolve it.`;
}

export function lookupModifier(set: ModifierSet, word: string): LookupResult {
  const folded = foldName(word);
  if (folded === "") return { status: "unresolved", word: folded, reason: "empty-word", detail: "The word is empty.", modifierId: null, alias: null, didYouMean: [] };
  const alias = findCoreAlias(folded);
  const w = alias === null ? folded : alias.to;

  const exact = set.modifiers.find((m) => m.core === w);
  if (exact !== undefined && unscoped(exact).length > 0) {
    const u = unscoped(exact);
    return { status: "resolved", word: folded, modifier: exact, unscopedStats: u, scopedCount: exact.stats.length - u.length, alias };
  }

  const hints = startingWith(set, w);
  const didYouMean = hints.slice(0, DID_YOU_MEAN_MAX);

  // An object with the same core exists, but it has scoped stats only. A plain word does not resolve to them.
  if (exact !== undefined) {
    return {
      status: "unresolved",
      word: folded,
      reason: "only-scoped",
      detail: `The object ${exact.id} has only scoped stats (${exact.stats.length}). A plain word does not resolve to them.${hintText(hints)}`,
      modifierId: exact.id,
      alias,
      didYouMean,
    };
  }

  // The word is a name core and the qualifier of a scoped stat, for example "attack speed per 10 devotion". It names a scoped form, so it does not resolve.
  let longest: ModifierObject | null = null;
  for (const m of set.modifiers) if (w.startsWith(m.core + " ") && (longest === null || m.core.length > longest.core.length)) longest = m;
  if (longest !== null) {
    const rest = w.slice(longest.core.length + 1);
    const named = longest.stats.some((s) => s.scope === "scoped" && s.qualifier !== null && s.qualifier.split("; ").some((p) => foldName(p) === rest));
    if (named) {
      return {
        status: "unresolved",
        word: folded,
        reason: "scoped-phrase",
        detail: `The words after the name core "${longest.core}" are the qualifier of a scoped stat of ${longest.id}. Scoped forms do not resolve from a word.`,
        modifierId: longest.id,
        alias,
        didYouMean,
      };
    }
  }
  return {
    status: "unresolved",
    word: folded,
    reason: "no-match",
    detail: `No name core equals the word.${hintText(hints)}`,
    modifierId: null,
    alias,
    didYouMean,
  };
}
