import { readPreviewData, type PreviewData } from "../../data/src/preview/browser.js";

/** Loads the prepared game data of this build. It throws when the file is not there or not valid. */
export async function loadPreviewData(signal: AbortSignal): Promise<PreviewData> {
  const response = await fetch(`${import.meta.env.BASE_URL}build/preview-data.json`, { signal });
  if (!response.ok) throw new Error(`Snapshot request failed (${response.status})`);
  return readPreviewData(await response.json());
}
