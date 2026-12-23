import type { Mapped, MappedIntent } from "../intent/map.js";
import type { PreviewData } from "./browser.js";
import { skillOptionLabels } from "./skill-labels.js";

export interface CharacterSource {
  characterClass: string;
  ascendancy: string;
}

interface SkillRequirement {
  sources: CharacterSource[];
  message: string;
  conflict: boolean;
}

/** The characters that can have a skill that only an ascendancy gives. null when the data does not show that. */
export function exclusiveSources(skillId: string, data: Pick<PreviewData, "objects" | "rules">): CharacterSource[] | null {
  const links = data.rules.ascendancyLinks.get(skillId);
  if (!links?.length) return null;
  const skill = data.objects.skills.find(({ id }) => id === skillId);
  // A tree link alone does not establish an exclusive source. Leave alternative or uncertain routes open.
  if (!skill || skill.craftingLevel !== 0 || skill.isUnique
    || data.rules.itemGrants.has(skillId) || data.rules.itemSources.has(skillId)) return null;
  const sources = links.flatMap((name) => {
    const source = data.objects.ascendancies.find((entry) => entry.name === name);
    return source?.className ? [{ characterClass: source.className, ascendancy: name }] : [];
  });
  return sources.length === links.length ? sources : null;
}

export function checkSkillAscendancies(mapped: MappedIntent, data: PreviewData, labels: ReadonlyMap<string, string> = skillOptionLabels(data)) {
  const { class: characterClass, ascendancy } = mapped.hard;
  const fitsChoice = (choice: typeof characterClass, name: string) => choice.mode === "engine_select"
    || (choice.mode === "must_use" ? choice.resolvedName === name : choice.resolvedName !== name);
  const fitsCharacter = (source: CharacterSource) =>
    fitsChoice(characterClass, source.characterClass) && fitsChoice(ascendancy, source.ascendancy);

  function requirement(match: Mapped): SkillRequirement | null {
    if (match.status !== "resolved" || match.resolvedId === null) return null;
    const sources = exclusiveSources(match.resolvedId, data);
    if (sources === null) return null;
    return {
      sources,
      message: `${labels.get(match.resolvedId) ?? match.resolvedName} requires ${sources.map((source) => `${source.characterClass} / ${source.ascendancy}`).join(" or ")}.`,
      conflict: !sources.some(fitsCharacter),
    };
  }

  const main = mapped.hard.mainSkill.mode === "must_use" ? requirement(mapped.hard.mainSkill) : null;
  const required = mapped.hard.requiredSkills.map(requirement);
  const interested = mapped.inspiration.skills.map(requirement);
  const mandatory = [main, ...required].filter((entry) => entry !== null);
  const common = (mandatory[0]?.sources ?? []).filter((source) => mandatory.every((entry) =>
    entry.sources.some((option) => option.ascendancy === source.ascendancy && option.characterClass === source.characterClass)));
  const compatible = common.filter(fitsCharacter);
  const blocking = mandatory.filter((entry) => entry.conflict).map((entry) => entry.message);
  if (mandatory.length > 0 && common.length === 0) {
    blocking.push("The required skills need different ascendancies. Remove a conflicting skill or change an additional skill to Interested in.");
  } else if (mandatory.length > 0 && compatible.length === 0 && blocking.length === 0) {
    blocking.push("No single required skill source matches the selected character.");
  }
  return { main, required, interested, common, compatible, blocking: [...new Set(blocking)] };
}
