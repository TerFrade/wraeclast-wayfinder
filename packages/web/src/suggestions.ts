import { mapIntent } from "../../data/src/intent/map.js";
import { mechanicTagIds } from "../../data/src/blueprint/rules.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { initialChoices, toBuildIntent } from "./form.js";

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

export function skillSuggestions(name: string, data: PreviewData): string[] {
  if (!name.trim()) return [];
  const intent = toBuildIntent({ ...initialChoices, mainSkill: name });
  const ids = new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id));
  const mapped = mapIntent(intent, data.objects, undefined, data.modifiers, { mainSkillIds: ids });
  const skill = data.objects.skills.find((item) => item.id === mapped.hard.mainSkill.resolvedId);
  if (mapped.hard.mainSkill.status !== "resolved" || skill === undefined) return [];
  return [...new Set(data.objects.tags.flatMap((tag) => {
    if (tag.class !== "mechanic" || tag.display === null || !skill.tags.includes(tag.id)) return [];
    const preference = toBuildIntent({ ...initialChoices, preferences: [{ mechanic: tag.display, weight: "medium" }] });
    const resolved = mapIntent(preference, data.objects, undefined, data.modifiers).preferences.mechanics[0];
    return resolved?.status === "resolved" && resolved.resolvedId !== null && mechanicTagIds(resolved.resolvedId, data.objects).includes(tag.id) ? [tag.display] : [];
  }))].sort();
}
