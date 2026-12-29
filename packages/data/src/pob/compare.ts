// Compares the values of Path of Building (PoB) with the separate calculation (decision 11 of docs/phases/04.6-brief.md).

import { DAMAGE_TYPES, type ExpectedValues } from "./expected.js";
import type { SetupValues } from "./format.js";

export interface ComparedValue {
  name: string;
  expected: number;
  /** null: PoB gives no value. */
  pob: number | null;
  /** The highest difference that is permitted. */
  limit: number;
  ok: boolean;
}

/** Limits: 1 for a hit or 0.5% if this is larger. 0.5% for a chance, a rate and a cost each second. 0 for a cost, because both calculations round it down. */
export function compareValues(expected: ExpectedValues, pob: SetupValues): ComparedValue[] {
  const row = (name: string, value: number, other: number | null, limit: number): ComparedValue => ({ name, expected: value, pob: other, limit, ok: other !== null && Math.abs(other - value) <= limit + 1e-9 });
  return [
    ...DAMAGE_TYPES.flatMap((type) => {
      const [own, other] = [expected.hit[type], pob.hit?.[type]];
      if (own === undefined && other === undefined) return [];
      return (["min", "max"] as const).map((end) => row(`${type} hit ${end}`, own?.[end] ?? 0, other?.[end] ?? null, Math.max(1, (own?.[end] ?? 0) * 0.005)));
    }),
    row("critical hit chance", expected.critChance, pob.critChance, expected.critChance * 0.005),
    row("speed", expected.rate, pob.speed, expected.rate * 0.005),
    expected.costPerSecond ? row("Mana each second", expected.cost, pob.manaCostPerSecond, expected.cost * 0.005) : row("Mana cost", expected.cost, pob.manaCost, 0),
  ];
}
