// Phase 2D, tag gaps: the Physical damage conversion of each damage part of a skill.
// A damage part is one stat set of a granted skill. Quality stats do not count.
// A stat set is a damage part when it has a conversion value, or when it has a damage value and it hits.
// A stat set with no damage value and no conversion value does not count. Unknown is not zero.

import type { SkillObject } from "../objects/schemas.js";
import type { Decision } from "./decisions.js";

interface Stat {
  id?: string;
  value?: number;
}
interface StatSet {
  static?: { stats?: (Stat | null)[] };
  per_level?: Record<string, { damage_multiplier?: number; stats?: (Stat | null)[] }>;
}
export type RawSkills = Readonly<Record<string, { stat_sets?: StatSet[] } | undefined>>;

const CONVERSION = /physical.*convert/;
const PHYSICAL_DAMAGE = /(?:base|weapon|added)_physical_damage|^base_physical_damage_to_deal/;

/** The converted percent of the Physical damage of each damage part, in source order. */
export function physicalParts(skill: SkillObject, raw: RawSkills): number[] {
  return skill.grantedSkills.flatMap((g) =>
    (raw[g.id]?.stat_sets ?? []).flatMap((set) => {
      const levels = Object.keys(set.per_level ?? {})
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => set.per_level![k]!);
      const stats = (set.static?.stats ?? []).map((s, i) => ({ id: s?.id ?? "", value: s?.value ?? levels.at(-1)?.stats?.[i]?.value ?? 0 }));
      const conversions = stats.filter((s) => CONVERSION.test(s.id));
      const has = (id: string): boolean => stats.some((s) => s.id === id);
      const hits = !has("base_deal_no_damage") && !has("display_statset_no_hit_damage");
      const damage = levels.some((l) => l.damage_multiplier !== undefined) || stats.some((s) => PHYSICAL_DAMAGE.test(s.id));
      return conversions.length > 0 || (hits && damage) ? [conversions.reduce((n, s) => n + s.value, 0)] : [];
    }),
  );
}

/** The decision for the tag "physical" from the parts. Null when no part converts Physical damage. */
export function conversionDecision(parts: readonly number[]): { decision: Decision; reason: string } | null {
  if (!parts.some((p) => p > 0)) return null;
  const keeps = parts.some((p) => p < 50);
  const list = parts.map((p) => `${p}%`).join(", ");
  return {
    decision: keeps ? "add" : "no",
    reason: `Physical conversion of each damage part: ${list}. ${keeps ? "At least one part converts less than 50%." : "Each part converts 50% or more."}`,
  };
}
