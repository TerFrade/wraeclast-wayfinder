import { requireSkillAilments, requireSkillEffects } from "../../data/src/blueprint/rules.js";
import { requireCombinationSkills } from "../../data/src/mechanics/combinations.js";
import { readPreviewData, type PreviewData } from "../../data/src/preview/browser.js";

/** Loads the prepared game data of this build. It throws when the file is not there or not valid. */
export async function loadPreviewData(signal: AbortSignal): Promise<PreviewData> {
  const response = await fetch(`${import.meta.env.BASE_URL}build/preview-data.json`, { signal });
  if (!response.ok) throw new Error(`Snapshot request failed (${response.status})`);
  const data = readPreviewData(await response.json());
  // An old file does not have these facts. The page then shows that the data is not available.
  requireSkillEffects(data.rules.skillEffects);
  requireSkillAilments(data.rules.skillAilments);
  requireCombinationSkills(data.combinationSkills);
  return data;
}
