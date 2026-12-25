// Other words that find a name in the mechanic search (D-126, decision 3). They are only a help in the search. The page shows and saves the known name.
// A word that means one name is in the synonym table (intent/synonyms.ts), so the mapper knows it too. A word here means more than one name, so the mapper does not use it.

import type { ResolvedType } from "../intent/map.js";
import { SYNONYMS } from "../intent/synonyms.js";

export const TOPIC_WORDS: readonly { words: readonly string[]; names: readonly string[] }[] = [
  { words: ["movement", "mobility"], names: ["Dash", "Teleport", "Leap", "Travel", "Movement Speed"] },
];

const MECHANIC_TYPES: readonly ResolvedType[] = ["keyword", "buildTag"];

/** The other words of a name, in lower case. id is the keyword or the build tag that the name means. null when it has none. */
export const searchWordsOf = (name: string, id: string | null): string[] => [
  ...SYNONYMS.filter(({ toType, toId }) => MECHANIC_TYPES.includes(toType) && toId === id).map(({ from }) => from.toLowerCase()),
  ...TOPIC_WORDS.filter(({ names }) => names.includes(name)).flatMap(({ words }) => words),
];
