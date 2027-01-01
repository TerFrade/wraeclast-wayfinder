// The words of the menu "Show" on the passive tree (phase 4.2B, decision 25). A word shows the nodes that have a line for it.
// There is no search in the game text. match.ts gives each line its subjects, the skills that it helps, and the names of its effects:
//   the names of its topic (TOPICS), of its smaller subjects (markNames), of the states that it needs or gives (STATES), and of the facts that a skill must have (factNames).
// A preference in "Preferences" uses the same names, so a word has one rule on the page and in the information of a node.
// A name is in these tables only if it is exactly the subject, the state or the fact. A name with a smaller meaning has no word, for example "Fire Resistance". The menu then says so.
import { factNames, markNames, subjectTopic, type SubjectId, type TreeEffect } from "./effects.js";
import type { EffectsData } from "./load-effects.js";
import type { AnswerId, LineAnswer, TreeBuild } from "./match.js";
import { shownName } from "./off-hand.js";
import { STATES } from "./states.js";

/** The same name with other capital letters is the same word. */
export const nameKey = (name: string): string => name.trim().toLowerCase();

/** The names of an effect. "topic" is the topic after the change of a locked node. A thing that must not be there gives no name. */
export function effectNames({ about = [], gives = [], states, needs }: Pick<TreeEffect, "about" | "gives" | "states" | "needs">, topic: SubjectId): string[] {
  const { words, preferences = [] } = subjectTopic(topic);
  const needed = (all: readonly { any: readonly string[]; not?: true }[]): string[] => all.flatMap(({ any, not }) => (not ? [] : any));
  const ofState = (id: string): string[] => [STATES[id]!.name, ...(STATES[id]!.preferences ?? [])];
  const names = [words, ...preferences, ...about.flatMap(markNames), ...[...gives, ...needed(states)].flatMap(ofState), ...needed(needs).flatMap(factNames)];
  return [...new Set(names.map(nameKey))];
}

/** Each name that a text of the tree has. A word without one of these names has no subject in the engine. */
export const knownNames = ({ texts }: Pick<EffectsData, "texts">): ReadonlySet<string> =>
  new Set(Object.values(texts).flatMap(({ effects }) => effects.flatMap((effect) => effectNames(effect, effect.topic))));

export type WordKind = "main skill" | "additional skill" | "defence" | "preference" | "tag" | "general";

export interface TreeWord {
  /** It stays the same after a change of a different choice. */
  id: string;
  kind: WordKind;
  name: string;
  /** The tree shows the nodes of this word at the start. */
  start: boolean;
  /** The answer of the line for this word. null: the line does not help it. A skill has its own answer, because a line can work for one skill of the build and be only possible for a different one. */
  answer: (line: LineAnswer) => AnswerId | null;
}

/**
 * The words of a build, in the order of the menu. "tags" has the names of the tags of the selected skills.
 * A name is one word: a defence wins over a preference, and a preference wins over a tag.
 * "without": the names that have no subject in the engine. They are not words. The menu names the preferences of them.
 */
export function treeWords({ skills }: Pick<EffectsData, "skills">, known: ReadonlySet<string>, build: Pick<TreeBuild, "mainSkill" | "otherSkills" | "mainDefence" | "secondDefence" | "preferences">, tags: readonly string[]): { words: TreeWord[]; without: Record<"preference" | "tag", string[]> } {
  const words: TreeWord[] = [];
  const without: Record<"preference" | "tag", string[]> = { preference: [], tag: [] };
  const add = (word: TreeWord): void => {
    if (words.every(({ id }) => id !== word.id)) words.push(word);
  };
  const ifShown = (test: (line: LineAnswer) => boolean): TreeWord["answer"] => (line) => (test(line) ? line.answer : null);
  const skill = (id: string, kind: "main skill" | "additional skill"): void =>
    add({ id: `skill:${id}`, kind, name: shownName(skills[id]!.name), start: kind === "main skill", answer: ({ about }) => about?.skills[id] ?? null });
  if (build.mainSkill !== null) skill(build.mainSkill, "main skill");
  for (const id of build.otherSkills) skill(id, "additional skill");
  for (const [name, subject] of [[build.mainDefence, "main defence"], [build.secondDefence, "second defence"]] as const)
    if (name !== null) add({ id: `name:${nameKey(name)}`, kind: "defence", name, start: true, answer: ifShown(({ about, subjects }) => about !== undefined && subjects.includes(subject)) });
  for (const [names, kind] of [[build.preferences, "preference"], [tags, "tag"]] as const)
    for (const name of names) {
      const key = nameKey(name);
      if (known.has(key)) add({ id: `name:${key}`, kind, name: name.trim(), start: kind === "preference", answer: ifShown(({ about }) => about?.names.includes(key) === true) });
      else if (Object.values(without).every((all) => all.every((one) => nameKey(one) !== key))) without[kind].push(name.trim());
    }
  add({ id: "general", kind: "general", name: "Helps each build", start: false, answer: ifShown(({ about, subjects }) => about !== undefined && subjects.includes("general")) });
  return { words, without };
}
