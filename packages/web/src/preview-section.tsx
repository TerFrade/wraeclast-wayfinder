import { ChevronDown, CircleAlert, TriangleAlert, Check } from "lucide-react";
import { BuildNotices } from "./form-parts.js";
import { SkillName } from "./info-box.js";
import { PreferencesSection, NeverUseConflicts } from "./preferences-section.js";
import { AddedMessage, AscendancySkills, disclosureHeader, Preview } from "./preview.js";
import { onSingleClick } from "./press.js";
import { SOURCE_NAME, type MainSkillStatus } from "./skill-list.js";
import { Button, Card, Disclosure, Notice } from "./ui.js";
import { VIEW_HEADING_ID, type Planner, type PlannerList } from "./use-planner.js";

function StatusLine({ ok, text }: { ok: boolean; text: string }) {
  const Icon = ok ? Check : TriangleAlert;
  return (
    <p className={`flex items-start gap-2 text-[13px] ${ok ? "text-success" : "text-warning"}`}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

function MainSkill({ skill }: { skill: MainSkillStatus | null }) {
  return (
    <Card className="space-y-2">
      <h3 className="font-display text-[22px] leading-7">Your main skill</h3>
      {skill === null ? (
        <p className="text-[13px] text-muted-foreground">You did not select a main skill yet.</p>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <SkillName id={skill.id} name={skill.label} />
            <span className="text-[13px] text-muted-foreground">{SOURCE_NAME[skill.source]}</span>
          </p>
          {skill.weapon && <StatusLine {...skill.weapon} />}
          {skill.offHand && <StatusLine {...skill.offHand} />}
          {skill.warnings.map((text) => (
            <StatusLine key={text} ok={false} text={`Warning: ${text}`} />
          ))}
          {skill.notes.map((text) => (
            <p key={text} className="text-[13px] text-muted-foreground">
              {text}
            </p>
          ))}
        </>
      )}
    </Card>
  );
}

/** Step 2: the skill list, or the conflict that hides it. */
export function PreviewSection({ planner, list }: { planner: Planner; list: PlannerList }) {
  const { errors, neverUse } = planner;
  const problems = [...list.conflicts, ...errors.map(({ message }) => message), ...(list.error ? [list.error] : [])];
  return (
    <section aria-labelledby={VIEW_HEADING_ID} className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={VIEW_HEADING_ID} tabIndex={-1} className="font-display text-2xl font-semibold">
          Skills
        </h2>
        {planner.openGuide && (
          <Button type="button" variant="outline" onClick={onSingleClick(planner.openGuide)}>
            Open the sample guide
          </Button>
        )}
      </div>
      <div className="empty:hidden [&>*:last-child]:mb-0">
        <BuildNotices notices={planner.notices} />
        {problems.length > 0 && (
          <Notice role="alert" tone="danger" className="mb-6">
            <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
            <ul className="min-w-0 space-y-1 text-sm">
              {problems.map((text, index) => (
                <li key={index}>{text}</li>
              ))}
            </ul>
          </Notice>
        )}
        <NeverUseConflicts neverUse={neverUse} />
      </div>
      <AddedMessage list={list} />
      {!list.hidden && (
        <>
          <MainSkill skill={list.mainSkill} />
          <AscendancySkills list={list} />
          <Preview list={list} />
        </>
      )}
      <Disclosure className="bg-card shadow-card">
        <summary className={disclosureHeader}>
          <ChevronDown
            className="size-4 shrink-0 -rotate-90 text-muted-foreground group-open:rotate-0"
            aria-hidden="true"
          />
          Change what you like
        </summary>
        <div className="px-2 pb-5 pt-2">
          <PreferencesSection preferences={planner.preferences} neverUse={neverUse} showConflicts={false} />
        </div>
      </Disclosure>
    </section>
  );
}
