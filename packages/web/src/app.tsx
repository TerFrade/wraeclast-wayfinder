import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { AdditionalSkillsSection } from "./additional-skills-section.js";
import { CharacterSection } from "./character-section.js";
import { GGG_NOTICE, type DataState } from "./feedback.js";
import type { Patch } from "./planner-actions.js";
import { PreferencesSection } from "./preferences-section.js";
import { loadPreviewData } from "./preview-data.js";
import { PreviewSection } from "./preview-section.js";
import { SkillsEquipmentSection } from "./skills-equipment-section.js";
import { Badge, Button, Notice } from "./ui.js";
import { usePlanner, type Planner } from "./use-planner.js";

function FormNotices({ notices }: { notices: Planner["notices"] }) {
  return (
    <>
      {notices.live !== undefined && (
        <Notice id="live-conflict" role="alert" tone="danger" className="mb-6">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          <span>{notices.live}</span>
        </Notice>
      )}
      {notices.class && (
        <Notice role="status" className="mb-6">
          <Info className="size-5 shrink-0" aria-hidden="true" />
          <span>{notices.class}</span>
        </Notice>
      )}
      {notices.character && (
        <Notice id="character-conflict" role="alert" tone="danger" className="mb-6">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-2">
            <p className="text-sm font-semibold">{notices.character.message}</p>
            {notices.character.common.map((source) => (
              <Button
                key={source.ascendancy}
                type="button"
                variant="secondary"
                className="h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left"
                onClick={() => notices.switchTo(source)}
              >
                Switch to {source.characterClass} / {source.ascendancy}
              </Button>
            ))}
          </div>
        </Notice>
      )}
    </>
  );
}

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

  return (
    <main className="mx-auto max-w-[68rem] px-5 py-16">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 pb-5 sm:mb-8">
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

      <form
        id="build-choices"
        aria-label="Build choices"
        onSubmit={planner.submit}
        className="@container relative overflow-hidden rounded-lg bg-card p-6 text-card-foreground shadow-card before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-primary md:p-8"
      >
        <FormNotices notices={planner.notices} />
        <div className="grid min-w-0 gap-x-8 gap-y-6 @min-[46rem]:grid-cols-2">
          <CharacterSection character={planner.character} />
          <SkillsEquipmentSection skills={planner.skills} />
          <PreferencesSection preferences={planner.preferences} />
          <AdditionalSkillsSection additional={planner.additional} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[13px] tabular-nums text-muted-foreground">
            {planner.preferenceCount} {planner.preferenceCount === 1 ? "preference" : "preferences"} selected
          </p>
          {/* A field that loses the focus can add notes above this button. The press keeps the focus, so the button does not move away before the click. Enter in a field also sends a click, with detail 0, and must not move the focus. */}
          <Button
            type="submit"
            disabled={planner.disabledReason !== undefined}
            aria-describedby={planner.disabledReason}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.focus();
            }}
          >
            Preview skills
          </Button>
        </div>
      </form>
      <PreviewSection preview={planner.preview} />
      <footer className="mt-6 text-[13px] text-muted-foreground">{GGG_NOTICE}</footer>
    </main>
  );
}
