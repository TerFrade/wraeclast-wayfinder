import { Preview } from "./preview.js";
import { Alert, AlertDescription, Button } from "./ui.js";
import type { Planner } from "./use-planner.js";

export function PreviewSection({ preview }: { preview: Planner["preview"] }) {
  const { submission } = preview;
  return (
    <section
      aria-labelledby="preview-heading"
      className="mt-6 space-y-4 rounded-lg bg-card px-4 py-5 text-card-foreground shadow-card sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="preview-heading" className="font-display text-2xl font-semibold">
            Skill preview
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Review your skill choices and ranked suggestions. Full build validation comes later.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left"
          onClick={() => {
            document.getElementById("build-choices")?.scrollIntoView({ behavior: "smooth", block: "start" });
            document.getElementById("mainSkill")?.focus({ preventScroll: true });
          }}
        >
          Edit choices
        </Button>
      </div>
      <div id="preview-status" role="status" className="text-[13px] text-muted-foreground">
        {preview.status}
      </div>
      {submission.status === "invalid" && (
        <Alert variant="destructive">
          <AlertDescription>
            <ul className="list-disc space-y-1 pl-5">
              {submission.errors.map((error) => (
                <li key={`${error.path}-${error.code}`}>{error.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {submission.status === "ready" && (
        <Preview
          result={submission.result}
          requestedMainSkill={preview.requestedMainSkill}
          mainSkillMessage={preview.mainSkillMessage}
          variantNames={preview.variantNames}
          skillLabels={preview.skillLabels}
        />
      )}
    </section>
  );
}
