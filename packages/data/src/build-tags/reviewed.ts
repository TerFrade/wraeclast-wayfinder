// The form of an entry in a reviewed list. "not known" means that the game text does not settle the question. It gives no match.

import type { ReviewedTagId } from "./texts.js";

export type ReviewedDecision = "yes" | "no" | "not known";

export interface ReviewedEntry {
  tagId: ReviewedTagId;
  /** A skill record or a support record. */
  recordId: string;
  name: string;
  decision: ReviewedDecision;
  reason: string;
  /** The game text of the decision, without link marks. A test checks that the data still has it. It is empty when only a hidden stat gives the decision. */
  text: string;
  /** The hidden stats that make the record a candidate, with their values. The game shows no text for them. A test checks that the data still has them. */
  stats?: readonly { id: string; value: number }[];
}

export interface SpeedEntry {
  recordId: string;
  name: string;
  /** The granted skill that has the value. */
  part: string;
  /** The value of the decision. A test checks that the data still has it. */
  value: number;
  decision: ReviewedDecision;
  reason: string;
  /** The game text of the decision, or the type of the part when it has no text for it. */
  text: string;
}
