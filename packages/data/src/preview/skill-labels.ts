import { plainNameSkill } from "../intent/map.js";
import { isAscendancyGem } from "../rank/needs.js";
import type { PreviewData } from "./browser.js";

/**
 * The source text of one record. The fields come from the prepared data (skill-sources.ts). It never names an unproved item.
 * An ascendancy ID and an item modifier use the same data as the source badges (needs.ts, skillSourceWays).
 */
function sourceText(id: string, data: PreviewData): string {
  const source = data.skillSources.get(id);
  const names = source?.names.join(" or ") ?? "";
  if (source?.kind === "gem") return "Skill gem";
  if (source?.kind === "unique-item")
    return names === ""
      ? "Unique item, name unknown"
      : `${source.use === "triggered" ? "Triggered by" : "Granted by"} ${names}`;
  if (source?.kind === "ascendancy") return `${names} skill`;
  if (source?.kind === "base-item") return names;
  if (isAscendancyGem(id)) return "Ascendancy skill";
  if (data.rules.itemSources.get(id)?.otherModifier) return "Item modifier";
  return data.rules.weaponRequirements.get(id) ?? "Source unknown";
}

/**
 * The label of each skill record, by record ID. The skill menus, the preview and the player messages use it, so a label means one record.
 * The record that the plain name means (plainNameSkill) has the plain name as its label. The other records of that name
 * follow it, with their source. A hidden variant never has the plain name, because the main skill menu does not show it.
 */
export function skillOptionLabels(data: PreviewData): Map<string, string> {
  const labels = new Map<string, string>();
  const byName = new Map<string, PreviewData["objects"]["skills"]>();
  for (const skill of data.objects.skills)
    byName.set(skill.displayName, [...(byName.get(skill.displayName) ?? []), skill]);
  const hidden = data.hiddenSkillVariants;
  for (const [name, records] of byName) {
    const shown = records.filter((skill) => !hidden.has(skill.id));
    const plain = plainNameSkill(shown);
    if (plain !== null) labels.set(plain.id, name);
    const others = [...shown, ...records.filter((skill) => hidden.has(skill.id))]
      .filter((skill) => skill !== plain)
      .map((skill) => ({ id: skill.id, source: sourceText(skill.id, data) }));
    for (const { id, source } of others) {
      const same = others.filter((item) => item.source === source);
      labels.set(
        id,
        `${name} · ${source}${same.length > 1 ? ` (${same.findIndex((item) => item.id === id) + 1})` : ""}`,
      );
    }
  }
  return labels;
}
