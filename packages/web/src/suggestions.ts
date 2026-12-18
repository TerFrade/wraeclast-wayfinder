import { mapIntent, type Mapped } from "../../data/src/intent/map.js";
import { mechanicTagIds } from "../../data/src/blueprint/rules.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";

export function reconcileSkillChoices(choices: BuildChoices, data: PreviewData, mainSkillIds: ReadonlySet<string>, mainSkillChanged = false) {
  const open: BuildChoices = {
    ...choices,
    characterClass: choices.inferredCharacter.characterClass ? "" : choices.characterClass,
    ascendancy: choices.inferredCharacter.ascendancy ? "" : choices.ascendancy,
    inferredCharacter: { characterClass: false, ascendancy: false },
  };
  const mapped = mapIntent(toBuildIntent(open), data.objects, undefined, data.modifiers, { mainSkillIds });
  const suggested = skillSuggestions([mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills], data);
  const suggestedKeys = suggested.map((name) => mechanicKey(name, data));
  open.preferences = choices.preferences.filter((preference) => {
    if (preference.source !== "skill") return true;
    const preferenceKey = mechanicKey(preference.mechanic, data);
    return suggestedKeys.some((key) => sameMechanic(key, preferenceKey));
  });
  const { main, common, compatible } = checkSkillAscendancies(mapped, data);
  const switchCharacter = mainSkillChanged && main?.sources.length === 1 && common.length === 1;
  const source = switchCharacter ? common[0] : compatible.length === 1 ? compatible[0] : undefined;
  const updated = source ? {
    ...open,
    ...source,
    inferredCharacter: {
      characterClass: open.characterClass !== source.characterClass,
      ascendancy: open.ascendancy !== source.ascendancy,
    },
  } : open;
  const changed = updated.characterClass !== choices.characterClass || updated.ascendancy !== choices.ascendancy;
  const notice = !changed ? "" : switchCharacter
    ? `${main!.message} Character selection updated automatically.`
    : source ? `Character updated to ${source.characterClass} / ${source.ascendancy} to match the required skills.`
      : "Automatically filled character choices reopened because the required skills changed.";
  return { choices: updated, notice };
}

export function mainSkillConflicts(name: string, choices: BuildChoices, data: PreviewData): boolean {
  if (!name.trim() || choices.additionalSkills.length === 0) return false;
  const mapped = mapIntent(toBuildIntent({ ...initialChoices, additionalSkills: choices.additionalSkills, mainSkill: name }), data.objects, undefined, data.modifiers, {
    mainSkillIds: new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id)),
  });
  const main = mapped.hard.mainSkill;
  return [...mapped.hard.requiredSkills, ...mapped.inspiration.skills].some((skill) =>
    main.resolvedId !== null && skill.resolvedId !== null
      ? main.resolvedId === skill.resolvedId
      : main.requestedName?.trim().toLowerCase() === skill.requestedName?.trim().toLowerCase());
}

export function mainSkillOptions(skills: PreviewData["objects"]["skills"], links: PreviewData["rules"]["ascendancyLinks"], ascendancy: string, blocked: ReadonlySet<string>) {
  const sources = new Map<string, string[]>();
  for (const skill of skills) {
    if (blocked.has(skill.displayName.trim().toLowerCase())) continue;
    const current = links.get(skill.id) ?? [];
    const previous = sources.get(skill.displayName);
    sources.set(skill.displayName, previous === undefined ? [...current] : previous.filter((name) => current.includes(name)));
  }
  const linked: string[] = [];
  const others: string[] = [];
  const descriptions = new Map<string, string>();
  for (const [name, grants] of sources) {
    (grants.includes(ascendancy) ? linked : others).push(name);
    if (grants.length > 0) descriptions.set(name, `${grants.join(", ")} skill`);
  }
  return { options: [...linked, ...others], dividerBefore: linked.length > 0 ? others[0] : undefined, descriptions };
}

export function skillOptionLabels(skills: PreviewData["objects"]["skills"], data: PreviewData): Map<string, string> {
  const labels = new Map<string, string>();
  const sourceLabel = (skill: (typeof skills)[number]) => {
    const source = data.rules.itemSources.get(skill.id);
    const grants = data.rules.itemGrants.get(skill.id);
    const ascendancies = data.rules.ascendancyLinks.get(skill.id);
    if (source?.uniqueModifier && source.otherModifier) return "Item source";
    if (source?.uniqueModifier || skill.isUnique) return "Unique skill";
    if (grants && grants.size > 0) return `${[...grants].join(", ")} skill`;
    if (ascendancies && ascendancies.length > 0) return `${ascendancies.join(", ")} skill`;
    if (skill.craftingLevel > 0) return "Skill gem";
    return "Source unknown";
  };
  const byName = new Map<string, typeof skills>();
  for (const skill of skills) {
    const group = byName.get(skill.displayName) ?? [];
    group.push(skill);
    byName.set(skill.displayName, group);
  }
  for (const skill of skills) {
    const sameName = byName.get(skill.displayName)!;
    if (sameName.length === 1) {
      labels.set(skill.id, skill.displayName);
      continue;
    }
    const source = sourceLabel(skill);
    const sameSource = sameName.filter((item) => sourceLabel(item) === source);
    const number = sameSource.length > 1 ? ` ${sameSource.findIndex((item) => item.id === skill.id) + 1}` : "";
    labels.set(skill.id, `${skill.displayName} · ${source}${number}`);
  }
  return labels;
}

export function mechanicKey(name: string, data: PreviewData): string[] {
  const normal = name.trim().toLowerCase();
  if (!normal) return [];
  const intent = toBuildIntent({ ...initialChoices, preferences: [{ mechanic: name, weight: "medium" }] });
  const match = mapIntent(intent, data.objects, undefined, data.modifiers).preferences.mechanics[0];
  if (match?.status !== "resolved" || match.resolvedId === null) return [`name:${normal}`];
  if (match.rule === "modifier") return [`modifier:${match.resolvedId}`];
  return [`id:${match.resolvedId}`, ...mechanicTagIds(match.resolvedId, data.objects).map((id) => `tag:${id}`)];
}

export const sameMechanic = (a: string[], b: string[]): boolean => a.some((key) => b.includes(key));

export function duplicatePreferences(names: string[], data: PreviewData): Map<number, number> {
  const seen: { keys: string[]; index: number }[] = [];
  const duplicates = new Map<number, number>();
  names.forEach((name, index) => {
    const key = mechanicKey(name, data);
    if (key.length === 0) return;
    const previous = seen.find((item) => sameMechanic(item.keys, key));
    if (previous === undefined) seen.push({ keys: key, index });
    else duplicates.set(index, previous.index);
  });
  return duplicates;
}

export function skillSuggestions(matches: readonly Mapped[], data: PreviewData): string[] {
  const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const tags = new Set<string>();
  for (const match of matches) {
    const ids = match.resolvedId !== null ? [match.resolvedId] : match.status === "ambiguous" ? match.candidates : [];
    const first = ids[0] === undefined ? undefined : byId.get(ids[0]);
    for (const tag of first?.tags ?? []) {
      if (ids.every((id) => byId.get(id)?.tags.includes(tag))) tags.add(tag);
    }
  }
  const names = data.objects.tags.flatMap((tag) => {
    if (tag.class !== "mechanic" || tag.display === null || !tags.has(tag.id)) return [];
    const preference = toBuildIntent({ ...initialChoices, preferences: [{ mechanic: tag.display, weight: "medium" }] });
    const resolved = mapIntent(preference, data.objects, undefined, data.modifiers).preferences.mechanics[0];
    return resolved?.status === "resolved" && resolved.resolvedId !== null && mechanicTagIds(resolved.resolvedId, data.objects).includes(tag.id) ? [tag.display] : [];
  }).sort();
  const duplicates = duplicatePreferences(names, data);
  return names.filter((_, index) => !duplicates.has(index));
}
