import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { AdditionalSkillsSection } from "./additional-skills-section.js";
import { BuildBar, BuildPanel, Steps } from "./build-panel.js";
import { CharacterSection } from "./character-section.js";
import { GGG_NOTICE, type DataState } from "./feedback.js";
import { BuildNotices } from "./form-parts.js";
import { InfoBox } from "./info-box.js";
import { DefenceSection } from "./defence-section.js";
import type { Patch } from "./planner-actions.js";
import { PreferencesSection } from "./preferences-section.js";
import { loadPreviewData } from "./preview-data.js";
import { PreviewSection } from "./preview-section.js";
import { SampleGuideView } from "./sample-guide.js";
import { SkillsEquipmentSection } from "./skills-equipment-section.js";
import { TreeStep } from "./tree-tab.js";
import { Badge } from "./ui.js";
import { usePlanner, VIEW_HEADING_ID } from "./use-planner.js";

/** The page has a maximum width, also for the passive tree. */
const COLUMN = "mx-auto max-w-[68rem] px-5";

/** start is only for a check that needs the page in a given state. The normal page does not use it. */
export function App({
  start: { snapshot: startSnapshot, ...startState } = {},
}: {
  start?: Patch & { snapshot?: DataState };
}) {
  const [snapshot, setSnapshot] = useState<DataState>(startSnapshot ?? { status: "loading" });
  const planner = usePlanner(snapshot, startState);
  const data = snapshot.status === "ready" ? snapshot.data : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function loadData() {
      try {
        const loaded = await loadPreviewData(controller.signal);
        if (!controller.signal.aborted) setSnapshot({ status: "ready", data: loaded });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ status: "unavailable" });
      }
    }
    void loadData();
    return () => controller.abort();
  }, []);

  /** The passive tree uses the full width of the content. The build panel is then below it. */
  const isTree = planner.tree !== undefined;
  return (
    <main className="py-16">
      <div className={COLUMN}>
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Wraeclast Wayfinder</p>
            <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Build planner</h1>
          </div>
          {data !== undefined && (
            <details className="max-w-full text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
              <summary className="cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden">
                Patch {data.objects.patch}
                {data.objects.hasUnverifiedPatch && (
                  <Badge tone="warning" className="ml-2">
                    <TriangleAlert className="size-4" aria-hidden="true" />
                    UNVERIFIED PATCH
                  </Badge>
                )}
              </summary>
              <p className="mt-2">Snapshot {data.snapshotId}</p>
            </details>
          )}
        </header>

        <Steps planner={planner} />
      </div>
      <div className={COLUMN}>
        <div
          className={
            isTree
              ? "grid grid-cols-1 gap-6 [&>aside]:static [&>aside]:max-h-none"
              : "grid gap-6 min-[900px]:grid-cols-[minmax(0,1fr)_19rem]"
          }
        >
          {planner.guide !== undefined ? (
            <SampleGuideView guide={planner.guide} />
          ) : planner.tree !== undefined ? (
            <TreeStep tree={planner.tree} />
          ) : planner.list === undefined ? (
            <form
              id="build-choices"
              aria-labelledby={VIEW_HEADING_ID}
              onSubmit={planner.submit}
              className="relative min-w-0 overflow-hidden rounded-lg bg-card p-6 text-card-foreground shadow-card before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-primary md:p-8"
            >
              <h2 id={VIEW_HEADING_ID} tabIndex={-1} className="mb-6 font-display text-2xl font-semibold">
                Your choices
              </h2>
              <BuildNotices notices={planner.notices} />
              <div className="space-y-8">
                <CharacterSection character={planner.character} />
                <SkillsEquipmentSection skills={planner.skills} />
                <DefenceSection defences={planner.defences} />
                <AdditionalSkillsSection additional={planner.additional} />
                <PreferencesSection preferences={planner.preferences} neverUse={planner.neverUse} />
              </div>
            </form>
          ) : (
            <PreviewSection planner={planner} list={planner.list} />
          )}
          <BuildPanel planner={planner} />
        </div>
        <BuildBar planner={planner} />
      </div>
      <InfoBox info={planner.info} view={planner.view} />
      <footer className={`${COLUMN} mt-6 text-[13px] text-muted-foreground`}>{GGG_NOTICE}</footer>
    </main>
  );
}
