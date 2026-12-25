import type { RuleProblem } from "../../data/src/blueprint/skill-rules.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills, requirementTextOf } from "../../data/src/preview/browser.js";
import { toBuildIntent, type BuildChoices } from "./form.js";
import type { IntentError } from "../../data/src/intent/schema.js";

export type PreviewResult = Extract<ReturnType<typeof previewSkills>, { ok: true }>;

export type DataState = { status: "loading" | "unavailable" } | { status: "ready"; data: PreviewData };

export type Submission =
  | { status: "initial" | "edited" }
  | { status: "invalid"; errors: IntentError[] }
  | { status: "ready"; result: PreviewResult };

/** Why a skill does not have a mechanic of its own, in words for the player. */
export const withoutMechanicText = (skill: string, mechanic: string, evidence: "uses" | "unsure" | "none"): string =>
  evidence === "unsure"
    ? `The data does not show for certain if ${skill} has ${mechanic}.`
    : evidence === "uses"
      ? `${skill} uses ${mechanic}, but does not have it as its own mechanic.`
      : `${skill} does not have ${mechanic}.`;

/**
 * Information on a preference that the main skill does not have (D-126, decision 7).
 * inList: a skill in the list has it. undefined when there is no list for the present choices. The text then says nothing about the list.
 */
export function mainSkillLacksText(mainSkill: string, inList: boolean | undefined): string {
  const lacks = `The game data does not show this for ${mainSkill}.`;
  if (inList === undefined) return lacks;
  return `${lacks} ${inList ? "The list shows other skills that have it." : "No skill in the list has it with your present choices."}`;
}

/** What a "Must" or a "Never use" means for one skill, in words for the player. */
export function ruleProblemText({ skill, mechanic, kind, evidence, reason }: RuleProblem): string {
  if (kind === "must") {
    const found = withoutMechanicText(skill, mechanic, evidence === "unsure" || evidence === "uses" ? evidence : "none");
    return `${found} “Must” applies to the suggested skills, so your main skill stays.`;
  }
  const because = reason === null ? "" : ` ${reason}`;
  switch (evidence) {
    case "tag":
      return `${skill} has the mechanic ${mechanic}, but you said “Never use”.`;
    case "build":
      return `${skill} has ${mechanic}, from a value in the game data, but you said “Never use”.`;
    case "uses":
      return `${skill} uses ${mechanic}. “Never use” does not remove a skill that only uses the mechanic.${because}`;
    case "mention":
      return `The text of ${skill} mentions ${mechanic}, but the skill has no tag for it. “Never use” does not remove it.`;
    case "unsure":
      return `The data does not show for certain if ${skill} has ${mechanic}. “Never use” does not remove it.`;
    default:
      return reason === null
        ? `The text of ${skill} shows ${mechanic}, but you said “Never use”.`
        : `${skill} can use ${mechanic}, but you said “Never use”.${because}`;
  }
}

/** The short text of a warning in the closed row of a suggested skill. */
export const ruleWarningLabel = ({ mechanic, evidence }: Pick<RuleProblem, "mechanic" | "evidence">): string =>
  `${evidence === "uses" ? "Uses" : evidence === "mention" ? "Mentions" : "May have"} ${mechanic}`;

/** The engine warnings that are not about a "Must", a "Never use" or a conflict. The page writes its own texts for those. */
export const otherWarnings = (
  warnings: readonly string[],
  exclusions: readonly { requestedName: string }[],
): string[] =>
  warnings.filter(
    (warning) =>
      !/^(CONFLICT|WARNING):/.test(warning) &&
      !exclusions.some(({ requestedName }) => warning === `unsure: ${requestedName}`),
  );

/** What stops the preview, without the conflicts with "Never use". */
function otherBlockers(result: PreviewResult, mainSkillMessage = mainSkillIssue(result)): string[] {
  const { mapped, ranking, characterSources } = result;
  const { refused, reason } = mapped.hard.mainSkill;
  // ranking.blocking has one text for each blocking entry of the report, in the same order.
  const entries = mapped.report.filter((entry) => entry.blocking);
  return [
    ...characterSources.blocking,
    ...(refused && reason !== null ? [reason] : []),
    ...ranking.blocking.filter((_, index) => !refused || entries[index]?.path !== "target.mainSkill.requestedName"),
    ...(ranking.lockedProblem === null || refused ? [] : [ranking.lockedProblem]),
    ...(ranking.locked?.weapon === "not-usable" && mainSkillMessage !== undefined ? [mainSkillMessage] : []),
  ];
}

/** Each text that says why the preview is blocked. mainSkillMessage is the text of the main skill field, when the page has it. */
export const blockingMessages = (result: PreviewResult, mainSkillMessage?: string): string[] => [
  ...otherBlockers(result, mainSkillMessage),
  ...result.ruleProblems.filter(({ blocking }) => blocking).map(ruleProblemText),
];

export interface BuildStatus {
  tone: "ok" | "info" | "problem";
  text: string;
}

/** The status in "Your build" and in the bar. blocked: a live check stops the preview. */
export function buildStatus(data: DataState["status"], submission: Submission, blocked: boolean): BuildStatus {
  if (data === "loading") return { tone: "info", text: "Loading the game data snapshot." };
  if (data === "unavailable")
    return { tone: "problem", text: "Game data unavailable. Prepare the local snapshot and reload this page." };
  if (blocked || (submission.status === "ready" && blockingMessages(submission.result).length > 0))
    return { tone: "problem", text: "Preview blocked. Review the conflicts." };
  if (submission.status === "edited") return { tone: "info", text: "Choices changed. Update preview." };
  if (submission.status === "invalid")
    return { tone: "problem", text: "Some choices need attention. Check the highlighted fields." };
  if (submission.status === "initial") return { tone: "info", text: "Choose your inputs, then preview skills." };
  return { tone: "ok", text: "No conflict found." };
}

type WeaponChoice = Pick<PreviewData["objects"]["weaponTypes"][number], "name" | "id" | "keywordId">;

export function offHandUnavailable(weapon: string, types: readonly WeaponChoice[]): boolean {
  const name = weapon.trim().toLowerCase();
  if (name === "") return false;
  const matches = types.filter((type) =>
    [type.name, type.id, type.keywordId].some((value) => value?.toLowerCase() === name),
  );
  const [main] = matches;
  return (
    matches.length === 1 &&
    main !== undefined &&
    [...types.map((type) => type.id), ...OFF_HAND_ITEM_IDS].every(
      (offHand) => checkEquipmentPair(main.id, offHand).state === "conflict",
    )
  );
}

/** D-023. The page shows this text at the bottom in every state. */
export const GGG_NOTICE = "This product isn't affiliated with or endorsed by Grinding Gear Games in any way.";

export interface LiveBlockers {
  blocked: boolean;
  /** The main skill needs a source. The main skill field shows this question. */
  sourceNeeded: boolean;
  /** Why the main skill cannot be a main skill. The main skill field shows it. */
  refused?: string | undefined;
  /** What the "Must" and "Never use" rules mean for the selected skills. The page shows them near the rules. */
  ruleProblems?: RuleProblem[] | undefined;
  /** The first other blocker. The page shows it above the form. */
  notice?: string | undefined;
}

/** What stops the preview now. While the player edits the main skill, its last value does not count. */
export function liveBlockers(choices: BuildChoices, data: PreviewData, editingMainSkill: boolean): LiveBlockers {
  const check = (value: BuildChoices) => {
    const result = previewSkills(toBuildIntent(value), data);
    if (!result.ok) return { messages: [], problems: [], sourceNeeded: false, refused: undefined };
    const { status, refused, reason } = result.mapped.hard.mainSkill;
    return {
      messages: otherBlockers(result, mainSkillIssue(result, data.rules)),
      problems: result.ruleProblems,
      sourceNeeded: status === "ambiguous",
      refused: refused ? (reason ?? undefined) : undefined,
    };
  };
  const open = { ...choices, mainSkill: "" };
  const { messages, problems, sourceNeeded, refused } = check(editingMainSkill ? open : choices);
  return {
    blocked: messages.length > 0 || problems.some(({ blocking }) => blocking),
    sourceNeeded,
    refused,
    ruleProblems: problems.length > 0 ? problems : undefined,
    notice: (sourceNeeded || refused !== undefined ? check(open).messages : messages)[0],
  };
}

/** The ID of the visible text that says why the preview button is disabled. undefined means that the button is enabled. */
export function disabledReasonId(state: {
  ready: boolean;
  characterConflict: boolean;
  equipmentConflictField: string | undefined;
  live: LiveBlockers;
}): string | undefined {
  if (!state.ready) return "preview-status";
  if (state.characterConflict) return "character-conflict";
  if (state.equipmentConflictField !== undefined) return `${state.equipmentConflictField}-message`;
  if (!state.live.blocked) return undefined;
  if (state.live.notice !== undefined) return "live-conflict";
  return state.live.sourceNeeded || state.live.refused !== undefined ? "mainSkill-message" : "never-use-conflict";
}

/** The main skill field points to the conflict, and does not say it again. */
export const NEVER_USE_POINTER = "This skill is in conflict with “Never use”. See the reason at the “Never use” field.";

export const chooseSourceMessage = (name: string): string =>
  `“${name}” has more than one source. Choose one from the list.`;

export const alreadyAdditionalMessage = (name: string): string =>
  `${name.trim()} is already an additional skill. Remove it there first.`;

export function mainSkillIssue(
  { mapped, ranking, labelsById }: PreviewResult,
  rules?: PreviewData["rules"],
): string | undefined {
  const choice = mapped.hard.mainSkill;
  if (ranking.lockedProblem !== null) {
    if (choice.refused && choice.reason !== null) return choice.reason;
    if (choice.status === "ambiguous") return chooseSourceMessage(choice.requestedName ?? "");
    return `We couldn’t find “${choice.requestedName}” in this snapshot. Choose a skill from the suggestions or check the spelling.`;
  }
  const locked = ranking.locked;
  if (locked?.weapon !== "not-usable") return undefined;
  const name = labelsById.get(locked.id)?.label ?? locked.name;
  const requirement = rules && locked.weaponSource === "gem-text" ? requirementTextOf(locked.id, rules) : undefined;
  return requirement === undefined
    ? `${name} can’t be used with the selected equipment. Choose different equipment or change the Main Skill.`
    : `${name} can’t be used with the selected equipment. Its weapon requirement is ${requirement}.`;
}

/** The problem of one field in the last preview. path is the place of the field in the build intent. */
export function issueFor(
  submission: Submission,
  path: string,
  rules?: PreviewData["rules"],
): string | undefined {
  if (submission.status === "invalid") return submission.errors.find((error) => error.path === path)?.message;
  if (submission.status !== "ready") return undefined;
  if (path === "target.mainSkill.requestedName") return mainSkillIssue(submission.result, rules);
  const { mapped } = submission.result;
  const entry = mapped.report.find((item) => item.blocking && item.path === path);
  if (entry !== undefined) return entry.reason ?? entry.note ?? "Review this choice.";
  if (path === "weapon.requestedName" && mapped.hard.equipmentPair?.state === "conflict")
    return mapped.hard.equipmentPair.message ?? "These items cannot be used together.";
  return undefined;
}

export interface FieldFeedback {
  message: string | undefined;
  /** Only a field without a message shows its notice. */
  notice: string | undefined;
  invalid: boolean;
  describedBy: string | undefined;
  /** Nothing more important hides the help text. */
  showHelp: boolean;
}

/** What one field shows. The first message counts. The field points to one text only, the most important one. */
export function fieldFeedback(
  id: string,
  {
    messages,
    notice,
    characterConflict = false,
    helpId,
  }: {
    messages: readonly (string | undefined)[];
    notice?: string | undefined;
    /** The character conflict above the form is about this field. */
    characterConflict?: boolean;
    /** The ID of the help text, when the field has one now. */
    helpId?: string | undefined;
  },
): FieldFeedback {
  const message = messages.find(Boolean);
  const shownNotice = message === undefined ? notice : undefined;
  const describedBy =
    message !== undefined
      ? `${id}-message`
      : characterConflict
        ? "character-conflict"
        : shownNotice
          ? `${id}-notice`
          : helpId;
  return {
    message,
    notice: shownNotice,
    invalid: message !== undefined || characterConflict,
    describedBy,
    showHelp: helpId !== undefined && describedBy === helpId,
  };
}
