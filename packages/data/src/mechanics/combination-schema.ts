// The form of the combination facts in the prepared page data. The types are in ailments.ts, reviewed-lists.ts and combinations.ts.
import { z } from "zod";
import { AILMENTS, DAMAGE_TYPES } from "./ailment-names.js";
import type { CombinationSkill } from "./combinations.js";

const text = z.string();
const strings = z.array(text);
const state = z.enum(["yes", "no", "not known"]);
const types = z.strictObject({ all: strings.optional(), any: strings.optional(), none: strings.optional(), weapons: strings.optional() });
const entry = { skillId: text, name: text, reason: text };
const ailments = z.array(z.enum(AILMENTS));

export const combinationSkillSchema: z.ZodType<CombinationSkill> = z.strictObject({
  id: text,
  name: text,
  facts: z.strictObject({
    ailments: z.record(z.enum(AILMENTS), z.strictObject({
      state,
      basis: z.enum(["damage", "chance", "reviewed", "stopped", "minion", "no source", "no decision"]),
      parts: strings,
      conditions: strings,
      note: text.nullable(),
    })),
    parts: z.array(z.strictObject({
      id: text,
      types: strings,
      hits: z.record(z.enum(DAMAGE_TYPES), z.strictObject({ state, conditions: strings })),
    })),
  }),
  names: z.array(z.strictObject({ ...entry, target: text, decision: z.enum(["names", "no", "not known"]) })),
  uses: z.array(z.strictObject({ ...entry, decision: z.enum(["uses", "no", "not known"]), ailments, other: types.nullable(), condition: text.nullable(), otherWays: text.nullable() })),
  empowers: z.array(z.strictObject({ ...entry, decision: z.enum(["empowers", "no", "not known"]), other: types.nullable(), condition: text.nullable(), otherWays: text.nullable() })),
  glory: z.array(z.strictObject({
    ...entry,
    decision: z.enum(["needs Glory", "no", "not known"]),
    action: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("hit"), types }),
      z.strictObject({ kind: z.literal("damage"), damage: z.array(z.enum(DAMAGE_TYPES)), overTime: z.boolean() }),
      z.strictObject({ kind: z.literal("ailment"), ailments }),
      z.strictObject({ kind: z.literal("other"), text }),
    ]).nullable(),
  })),
});
