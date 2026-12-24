import { Check, ChevronDown, Info } from "lucide-react";
import { useId, type ReactNode } from "react";
import type { SampleAct, SampleCheck, SampleSkill, SampleSupport } from "../../data/src/guide/sample-guide-schema.js";
import { disclosureHeader } from "./preview.js";
import { Badge, Card, Chip, Disclosure, Notice } from "./ui.js";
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

function Lines({ name, lines }: { name: string; lines: readonly string[] }) {
  return (
    <div className="space-y-1">
      <dt className="font-semibold text-foreground">{name}</dt>
      {lines.map((line) => (
        <dd key={line} className="text-foreground-soft">
          {line}
        </dd>
      ))}
    </div>
  );
}

/** The badges beside the name of a skill are larger than the other badges of the page. */
const titleBadge = "min-h-[26px] font-sans text-[15px]";

function Support({ label, support: { name, gains, costs, howItWorks } }: { label: string; support: SampleSupport }) {
  return (
    <div className="min-w-0 space-y-2">
      <p>
        <span className="block text-[13px] text-muted-foreground">{label}</span>
        <span className="font-semibold text-foreground">{name}</span>
      </p>
      <dl className="space-y-2 text-[13px]">
        {gains.length > 0 && <Lines name="Gains" lines={gains} />}
        <Lines name="Costs" lines={costs.length > 0 ? costs : ["No cost in the game text."]} />
        {howItWorks.length > 0 && <Lines name="How it works" lines={howItWorks} />}
      </dl>
    </div>
  );
}

/** The lines beside "or" are decoration. They fade at the outer ends. They are horizontal when the supports are above each other. */
const orDivider =
  "flex items-center gap-3 text-sm font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-linear-to-r before:from-transparent before:to-muted-foreground after:h-px after:flex-1 after:bg-linear-to-l after:from-transparent after:to-muted-foreground sm:flex-col sm:gap-2 sm:before:h-auto sm:before:w-px sm:before:bg-linear-to-b sm:after:h-auto sm:after:w-px sm:after:bg-linear-to-t";

function Skill({ skill }: { skill: SampleSkill }) {
  const sockets = skill.supports.length;
  return (
    <Disclosure open className="bg-card shadow-card">
      <summary className={disclosureHeader}>
        {/* The margin puts the arrow in the middle of the first line of the name, also when the row wraps. */}
        <ChevronDown
          className="mt-1.5 size-4 shrink-0 -rotate-90 self-start text-muted-foreground group-open:rotate-0"
          aria-hidden="true"
        />
        <h3 className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 font-display text-[22px] leading-7">{skill.name}</span>
          <Badge tone="accent" className={titleBadge}>
            {skill.role === "main" ? "Main skill" : "Second skill"}
          </Badge>
          {skill.temporary !== null && <Badge className={titleBadge}>Temporary</Badge>}
          <span className="font-sans text-[15px] font-normal text-muted-foreground">Gem level {skill.gemLevel} or higher</span>
        </h3>
      </summary>
      {/* The space at the top keeps the focus outline of the title row off the text. */}
      <div className="space-y-4 pb-5 pt-3">
        {skill.descriptions.map((text) => (
          <p key={text} className="text-sm text-foreground-soft">
            {text}
          </p>
        ))}
        <p className="text-sm">
          This skill has {sockets} support sockets. Use one support in each socket.
        </p>
        <ul aria-label={`Supports of ${skill.name}`} className="space-y-3">
          {skill.supports.map(({ first, alternative }, index) => (
            <li key={first.id} className="space-y-3 rounded-md bg-muted p-4">
              <h4 className="font-semibold">Support socket {index + 1}</h4>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-4">
                <Support label="First choice" support={first} />
                <p className={orDivider}>or</p>
                <Support label="Alternative" support={alternative} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Disclosure>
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

function Setup({ act }: { act: SampleAct }) {
  const temporary = act.skills.flatMap((skill) => (skill.temporary === null ? [] : [{ name: skill.name, text: skill.temporary }]));
  return (
    <>
      <section aria-label={`Skills of Act ${act.act}`} className="space-y-4">
        <p className="text-sm text-foreground-soft">
          The first choice is a start. The alternative can change how the skill plays. These choices do not come from a
          damage calculation.
        </p>
        {act.skills.map((skill) => (
          // The key has the act, so that each part is open at the start.
          <Skill key={`${act.act} ${skill.id}`} skill={skill} />
        ))}
      </section>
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
          strong.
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
 * It has no information box, because the box uses the choices of the player.
 */
export function SampleGuideView({ guide }: { guide: PlannerGuide }) {
  const { samples, sampleId, tab, change } = guide;
  const sample = samples.find(({ id }) => id === sampleId) ?? samples[0]!;
  const act = sample.acts.find((one) => one.act === guide.act) ?? sample.acts[0]!;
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
        <div className="space-y-2">
          <Selection
            name="Act"
            value={act.act}
            options={sample.acts.map((one) => ({ value: one.act, label: `Act ${one.act}` }))}
            onChange={(value) => change({ act: value })}
          />
          <p className="text-[13px] text-muted-foreground">Each act shows the setup near the end of that act.</p>
        </div>
      </Card>
      {tab === "tree" ? (
        <Card>
          <p className="text-sm">The passive tree is not available yet.</p>
        </Card>
      ) : (
        <Setup act={act} />
      )}
    </section>
  );
}
