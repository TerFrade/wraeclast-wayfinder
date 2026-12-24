// The finished texts of the sample guides in the page data. sample-guides.ts makes and checks them.
// This file does not import the support rules, so the page stays small.
import { z } from "zod";

const texts = z.array(z.string());

const sampleSupport = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** The lines of the game text in the reviewed group, and a cost multiplier above 100% as a cost. */
  gains: texts,
  costs: texts,
  howItWorks: texts,
});

const sampleSkill = z.strictObject({
  id: z.string(),
  name: z.string(),
  gemLevel: z.number().int(),
  role: z.enum(["main", "second"]),
  /** Why the skill is temporary, and when a different skill replaces it. null for a skill that is not temporary. */
  temporary: z.string().nullable(),
  /** The text of each granted skill, without link marks. */
  descriptions: texts,
  supports: z.array(z.strictObject({ first: sampleSupport, alternative: sampleSupport })),
});

const sampleAct = z.strictObject({
  act: z.number().int(),
  skills: z.array(sampleSkill),
  together: z.strictObject({ text: z.string(), quotes: z.array(z.strictObject({ skill: z.string(), text: z.string() })) }),
  /** The names that are new or removed. null for the first act of the sample. */
  changes: z.strictObject({ newSkills: texts, removedSkills: texts, newSupports: texts, removedSupports: texts }).nullable(),
  /** One entry for each support rule. The build stops for a "no", so the page never shows one. */
  checks: z.array(z.strictObject({ rule: z.string(), state: z.enum(["yes", "not known"]), text: z.string() })),
});

export const sampleGuideSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  characterClass: z.string(),
  /** null: no skill of the sample has a weapon need in the data. */
  weapon: z.string().nullable(),
  acts: z.array(sampleAct).min(1),
});

export type SampleGuide = z.infer<typeof sampleGuideSchema>;
export type SampleAct = z.infer<typeof sampleAct>;
export type SampleSkill = z.infer<typeof sampleSkill>;
export type SampleSupport = z.infer<typeof sampleSupport>;
export type SampleCheck = SampleAct["checks"][number];
