// Shared types for the raw file schemas.
// A schema checks the SHAPE of the fields that later phases need.
// Schemas use loose objects: unknown fields stay. A check reports. It never changes data.
// Missing values are never defaulted or coerced. Unknown is not zero.

import { z } from "zod";

export type FileFormat = "json" | "text";

export interface SchemaRule {
  /** Short name shown in the report. */
  readonly name: string;
  /** Matches the file path in the manifest (relative to the snapshot files folder). */
  readonly pattern: RegExp;
  /** "json" parses the file as JSON. "text" checks the trimmed text. */
  readonly format: FileFormat;
  readonly schema: z.ZodType;
}

/** An object with a text key and a value of one shape. */
export function dict<T extends z.ZodType>(value: T): z.ZodRecord<z.ZodString, T> {
  return z.record(z.string(), value);
}

export const str = z.string();
export const num = z.number();
export const bool = z.boolean();
export const strArray = z.array(z.string());
