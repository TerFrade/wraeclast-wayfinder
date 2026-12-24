import { Check, Info } from "lucide-react";
import { useId, type ReactNode } from "react";
import type { SampleAct, SampleCheck, SampleSkill, SampleSupport } from "../../data/src/guide/sample-guide-schema.js";
import { Part as InfoPart, SampleName, titleClass, useCloseInfoBox } from "./info-box.js";
import { Badge, Card, Chip, Notice } from "./ui.js";
import { VIEW_HEADING_ID, type PlannerGuide } from "./use-planner.js";

const TABS = [
  { value: "setup", label: "Skill setup" },
  { value: "tree", label: "Tree" },
] as const;

/** Buttons for one selection. A long name can use two lines. */
function Selection<T extends string | number>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <Chip
          key={option.value}
          selected={option.value === value}
          className="h-auto min-h-8 max-w-full cursor-pointer py-1 text-left"
          onClick={() => onChange(option.value)}
        >
          {option.value === value && <Check size={14} className="shrink-0" aria-hidden="true" />}
          <span className="min-w-0">{option.label}</span>
        </Chip>
      ))}
    </div>
  );
}

const gemLevelText = ({ gemLevel }: SampleSkill): string => `Gem level ${gemLevel} or higher`;

function InfoLines({ title, lines }: { title: string; lines: readonly string[] }) {
  return (
    <InfoPart title={title}>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </InfoPart>
  );
}

/** The content of the information box for a support of the sample. */
export function SupportInfoContent({ support: { name, gains, costs, howItWorks } }: { support: SampleSupport }) {
  return (
    <>
      <h3 className={titleClass}>{name}</h3>
      {gains.length > 0 && <InfoLines title="Gains" lines={gains} />}
      <InfoLines title="Costs" lines={costs.length > 0 ? costs : ["No cost in the game text."]} />
      {howItWorks.length > 0 && <InfoLines title="How it works" lines={howItWorks} />}
    </>
  );
}

/** The content of the information box for a skill of the sample. */
export function SampleSkillInfoContent({ skill }: { skill: SampleSkill }) {
  return (
    <>
      <h3 className={titleClass}>{skill.name}</h3>
      <p>{gemLevelText(skill)}</p>
      <InfoLines title="Description" lines={skill.descriptions} />
    </>
  );
}

/**
 * The line from the name of the skill to one socket. The horizontal part is at the middle of the first text line: the top
 * padding (20 px, or 8 px from 640 px) and half of the 20 px line height. The space between the sockets is padding, so the
 * vertical part has no gap. At the last socket, the vertical part ends at the horizontal part.
 */
const branch =
  "relative pt-5 pl-8 before:absolute before:top-0 before:left-2 before:w-px before:bg-muted-foreground not-last:before:bottom-0 last:before:h-[30px] after:absolute after:top-[29px] after:left-2 after:h-px after:w-4 after:bg-muted-foreground sm:pt-2 sm:last:before:h-[18px] sm:after:top-[17px]";

/** The lines beside "or" are decoration. They fade at the outer ends. */
const orDivider =
  "flex w-16 shrink-0 items-center gap-2 text-sm font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-linear-to-r before:from-transparent before:to-muted-foreground after:h-px after:flex-1 after:bg-linear-to-l after:from-transparent after:to-muted-foreground";

/** Only a screen reader gets the label. The order shows which support is the first choice. */
function Support({ label, support }: { label: string; support: SampleSupport }) {
  return (
    <p className="min-w-0">
      <span className="sr-only">{label}</span>{" "}
      <SampleName name={support.name} content={<SupportInfoContent support={support} />} />
    </p>
  );
}

/** The badges beside the name of a skill are larger than the other badges of the page. */
const titleBadge = "min-h-[26px] text-[15px]";

function Skill({ skill }: { skill: SampleSkill }) {
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="min-w-0">
          <SampleName
            name={skill.name}
            content={<SampleSkillInfoContent skill={skill} />}
            className="text-[22px] leading-7"
          />
        </h3>
        <Badge tone="accent" className={titleBadge}>
          {skill.role === "main" ? "Main skill" : "Second skill"}
        </Badge>
        {skill.temporary !== null && <Badge className={titleBadge}>Temporary</Badge>}
        <span className="text-[15px] text-muted-foreground">{gemLevelText(skill)}</span>
      </div>
      {/* From 640 px, the sockets share three columns, so each "or" is in one line. The longest name sets the width of a column. */}
      <ul
        aria-label={`Supports of ${skill.name}`}
        className="sm:grid sm:grid-cols-[auto_4rem_auto] sm:justify-start sm:gap-x-9"
      >
        {skill.supports.map(({ first, alternative }, index) => (
          <li key={first.id} className={`grid items-start gap-y-1 sm:col-span-full sm:grid-cols-subgrid ${branch}`}>
            <p className="sr-only">Socket {index + 1}</p>
            <Support label="First choice" support={first} />
            <p className={orDivider}>or</p>
            <Support label="Alternative" support={alternative} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card className="space-y-3 text-sm text-foreground-soft">
        <h3 id={id} className="font-display text-[22px] leading-7 text-foreground">
          {title}
        </h3>
        {children}
      </Card>
    </section>
  );
}

function Changes({ changes, before }: { changes: NonNullable<SampleAct["changes"]>; before: number }) {
  const rows = [
    ["New skills", changes.newSkills],
    ["Removed skills", changes.removedSkills],
    ["New supports", changes.newSupports],
    ["Removed supports", changes.removedSupports],
  ] as const;
  return (
    <Part title={`Changes from Act ${before}`}>
      <dl className="space-y-3">
        {rows.map(([name, names]) => (
          <div key={name}>
            <dt className="font-semibold text-foreground">{name}</dt>
            <dd>{names.join(", ") || "None"}</dd>
          </div>
        ))}
      </dl>
    </Part>
  );
}

function CheckRow({ check: { rule, state, text } }: { check: SampleCheck }) {
  const passes = state === "yes";
  const Icon = passes ? Check : Info;
  return (
    <li className="flex items-start gap-2">
      <Icon className={`size-4 shrink-0 translate-y-0.5 ${passes ? "text-success" : "text-warning"}`} aria-hidden="true" />
      <div className="min-w-0">
        <p>
          <span className="font-semibold text-foreground">{rule}</span>{" "}
          <span className={passes ? "text-success" : "text-warning"}>{passes ? "Yes" : "Not known"}</span>
        </p>
        <p className="text-[13px]">{text}</p>
      </div>
    </li>
  );
}

function Skills({ act }: { act: SampleAct }) {
  return (
    <>
      <p className="text-sm text-foreground-soft">
        The setup near the end of Act {act.act}. Each line is one support socket: use the first choice, or the alternative
        after it. Select a name to see its details.
      </p>
      {/* More space between the skills than inside a skill. */}
      <div className="space-y-8 pt-2">
        {act.skills.map((skill) => (
          <Skill key={skill.id} skill={skill} />
        ))}
      </div>
    </>
  );
}

/** The parts below the first card. */
function SetupDetails({ act }: { act: SampleAct }) {
  const temporary = act.skills.flatMap((skill) => (skill.temporary === null ? [] : [{ name: skill.name, text: skill.temporary }]));
  return (
    <>
      <Part title="How the skills work together">
        <p>{act.together.text}</p>
        {act.together.quotes.map(({ skill, text }) => (
          <p key={text}>
            The game text of {skill} says: &quot;{text}&quot;
          </p>
        ))}
      </Part>
      {temporary.map(({ name, text }) => (
        <Part key={name} title={`Why ${name} is temporary`}>
          <p>{text}</p>
        </Part>
      ))}
      {act.changes && <Changes changes={act.changes} before={act.act - 1} />}
      <Part title="Checks">
        <p>
          These rules were checked for each combination of the choices. A &quot;Yes&quot; does not say that the build is
          strong. The choices do not come from a damage calculation.
        </p>
        <ul className="space-y-3">
          {act.checks.map((check) => (
            <CheckRow key={check.rule} check={check} />
          ))}
        </ul>
      </Part>
    </>
  );
}

/**
 * The sample guide. The build of the page data made and checked its texts.
 * Its names open the information box with the texts of the sample. The box does not use the choices of the player.
 */
export function SampleGuideView({ guide }: { guide: PlannerGuide }) {
  const { samples, sampleId, tab, change } = guide;
  const sample = samples.find(({ id }) => id === sampleId) ?? samples[0]!;
  const act = sample.acts.find((one) => one.act === guide.act) ?? sample.acts[0]!;
  useCloseInfoBox(`${sample.id} ${act.act} ${tab}`);
  return (
    <section aria-labelledby={VIEW_HEADING_ID} className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <h2 id={VIEW_HEADING_ID} tabIndex={-1} className="font-display text-2xl font-semibold">
        Sample guide
      </h2>
      <Notice>
        <Info className="size-5 shrink-0" aria-hidden="true" />
        <p className="min-w-0 text-sm">This is a sample. It is not your build. It does not use your choices.</p>
      </Notice>
      <Card className="space-y-4">
        <Selection
          name="Sample"
          value={sample.id}
          options={samples.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(value) => change({ sampleId: value })}
        />
        <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <div>
            <dt className="text-[13px] text-muted-foreground">Class</dt>
            <dd>{sample.characterClass}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Weapon</dt>
            <dd>{sample.weapon ?? "No weapon requirement listed"}</dd>
          </div>
        </dl>
        <Selection name="Part of the guide" value={tab} options={TABS} onChange={(value) => change({ tab: value })} />
        <Selection
          name="Act"
          value={act.act}
          options={sample.acts.map((one) => ({ value: one.act, label: `Act ${one.act}` }))}
          onChange={(value) => change({ act: value })}
        />
        {tab === "tree" ? <p className="text-sm">The passive tree is not available yet.</p> : <Skills act={act} />}
      </Card>
      {tab === "setup" && <SetupDetails act={act} />}
    </section>
  );
}
