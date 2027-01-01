// The names of the ailments and damage types, and two small rules that the first page uses.
// They are not in ailments.ts, because that file also loads the reviewed decisions. The page loads those only with the tree.

export const AILMENTS = ["Shock", "Ignite", "Freeze", "Chill", "Poison", "Bleeding"] as const;
export type Ailment = (typeof AILMENTS)[number];

export const DAMAGE_TYPES = ["Physical", "Lightning", "Fire", "Cold", "Chaos"] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/** The damage type that causes an ailment. Poison and Bleeding also need their own chance: see CHANCE_NEEDS in ailments.ts. */
export const CAUSED_BY: Readonly<Partial<Record<Ailment, DamageType>>> = { Shock: "Lightning", Ignite: "Fire", Freeze: "Cold", Chill: "Cold" };

export const isMinionPart = (types: readonly string[]): boolean => types.includes("CreatesMinion") || types.includes("CommandsMinions");
