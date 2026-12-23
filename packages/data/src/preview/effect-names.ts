// The modifier names that the mechanic search offers (D-090, decisions 5 and 6).
// This hides a name in the search only. The engine still scores a hidden name that the player types.

import { foldName } from "../objects/modifier-name.js";
import type { ModifierObject } from "../objects/modifier-schemas.js";
import type { ObjectSet } from "../objects/schemas.js";
import type { SkillEffects } from "../objects/skill-effects.js";

export interface NameDecision {
  name: string;
  decision: "hide";
  reason: string;
}

const OWN_LIMIT = "The lines state the base limit of the skill itself.";

/** The reviewed names that say nothing or that mislead the player. A small number of skills is no reason. */
export const NAME_DECISIONS: readonly NameDecision[] = [
  { name: "Buried Blade Limit", decision: "hide", reason: `${OWN_LIMIT} A text such as "+10 to Buried Blade Limit" is also that base limit.` },
  { name: "damage", decision: "hide", reason: "The word has no type or source. It matches skills for very different reasons." },
  { name: "Fissure Limit", decision: "hide", reason: OWN_LIMIT },
  { name: "Limit of Tornadoes", decision: "hide", reason: OWN_LIMIT },
  { name: "Limit of Vortices", decision: "hide", reason: OWN_LIMIT },
  { name: "maximum number of Raging Spirits", decision: "hide", reason: OWN_LIMIT },
  { name: "Spirit Limit", decision: "hide", reason: OWN_LIMIT },
  { name: "Totem Limit", decision: "hide", reason: OWN_LIMIT },
  { name: "Verisium Manifestation Limit", decision: "hide", reason: OWN_LIMIT },
  { name: "Wardbound Minion Limit", decision: "hide", reason: OWN_LIMIT },
];

const wordsOf = (text: string): string => ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;

/** The name contains all words of one of the terms, next to each other. */
const containsOne = (name: string, terms: readonly (string | null)[]): boolean => {
  const words = wordsOf(name);
  return terms.some((term) => term !== null && term.trim() !== "" && words.includes(wordsOf(term)));
};

/** The mechanic tags whose ID or display name is in the name. */
export const tagsInName = (name: string, { tags }: Pick<ObjectSet, "tags">): ObjectSet["tags"] =>
  tags.filter((tag) => tag.class === "mechanic" && containsOne(name, [tag.id, tag.display]));

/** Why the search does not offer a modifier that skills change. null when it can offer it. */
export function hiddenNameReason({ name, core, stats }: ModifierObject, objects: Pick<ObjectSet, "tags" | "keywords">): string | null {
  const reviewed = NAME_DECISIONS.find((entry) => foldName(entry.name) === core);
  if (reviewed !== undefined) return reviewed.reason;
  const onItems = stats.some(({ scope, usedByMods }) => scope !== "scoped" && usedByMods > 0);
  const namesMechanic = tagsInName(name, objects).length > 0 || objects.keywords.some((keyword) => keyword.class === "mechanic" && containsOne(name, [keyword.id, keyword.term]));
  return onItems || namesMechanic ? null : "No item modifier uses it without a condition, and the name contains no mechanic tag or keyword.";
}

/** The modifiers that at least one of the skills gives or increases and that the search can offer. The caller checks that the mapper resolves the name. */
export function offeredEffects(modifiers: readonly ModifierObject[], objects: Pick<ObjectSet, "tags" | "keywords">, effects: SkillEffects, skillIds: Iterable<string>): ModifierObject[] {
  const helped = new Set([...skillIds].flatMap((id) => [...(effects.get(id) ?? [])].filter(([, lines]) => lines.some(({ helps }) => helps)).map(([modifierId]) => modifierId)));
  return modifiers.filter((modifier) => helped.has(modifier.id) && hiddenNameReason(modifier, objects) === null);
}
