import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills } from "../../data/src/preview/browser.js";
import { toBuildIntent, type BuildChoices } from "./form.js";
import type { IntentError } from "../../data/src/intent/schema.js";
import { suggestionList } from "./suggestions.js";

export type PreviewResult = Extract<ReturnType<typeof previewSkills>, { ok: true }>;

export type DataState = { status: "loading" | "unavailable" } | { status: "ready"; data: PreviewData };

export type Submission =
  | { status: "initial" | "edited" }
  | { status: "invalid"; errors: IntentError[] }
  | { status: "ready"; result: PreviewResult };

export function blockingMessages({ ranking, characterSources }: PreviewResult): string[] {
  return [
    ...characterSources.blocking,
    ...ranking.blocking,
    ...(ranking.lockedProblem === null ? [] : [ranking.lockedProblem]),
    ...(ranking.locked?.warnings.filter((message) => message.startsWith("CONFLICT:")) ?? []),
  ];
}

/** The status line of the preview section. */
export function statusText(data: DataState["status"], submission: Submission): string {
  if (data === "loading") return "Loading the game data snapshot.";
  if (data === "unavailable") return "Game data unavailable. Prepare the local snapshot and reload this page.";
  if (submission.status === "edited") return "Choices changed. Update preview.";
  if (submission.status === "invalid") return "Some choices need attention. Check the highlighted fields.";
  if (submission.status !== "ready") return "Choose your inputs, then preview skills.";
  if (blockingMessages(submission.result).length > 0) return "Preview blocked. Review the conflicts.";
  const { total, message } = suggestionList(submission.result.ranking);
  return message ?? (total === 1 ? "1 skill matches your preferences." : `${total} skills match your preferences.`);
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
  /** The first other blocker. The page shows it above the form. */
  notice?: string | undefined;
}

/** What stops the preview now. While the player edits the main skill, its last value does not count. */
export function liveBlockers(choices: BuildChoices, data: PreviewData, editingMainSkill: boolean): LiveBlockers {
  const check = (value: BuildChoices) => {
    const result = previewSkills(toBuildIntent(value), data);
    return {
      messages: result.ok ? blockingMessages(result) : [],
      sourceNeeded: result.ok && result.mapped.hard.mainSkill.status === "ambiguous",
    };
  };
  const open = { ...choices, mainSkill: "" };
  const { messages, sourceNeeded } = check(editingMainSkill ? open : choices);
  return { blocked: messages.length > 0, sourceNeeded, notice: (sourceNeeded ? check(open).messages : messages)[0] };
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
  return state.live.notice === undefined ? "mainSkill-message" : "live-conflict";
}

export const chooseSourceMessage = (name: string): string =>
  `“${name}” has more than one source. Choose one from the list.`;

export const alreadyAdditionalMessage = (name: string): string =>
  `${name.trim()} is already an additional skill. Remove it there first.`;

export function mainSkillIssue(
  { mapped, ranking }: PreviewResult,
  weaponRequirements?: ReadonlyMap<string, string>,
): string | undefined {
  const choice = mapped.hard.mainSkill;
  if (ranking.lockedProblem !== null) {
    if (choice.status === "ambiguous") return chooseSourceMessage(choice.requestedName ?? "");
    return `We couldn’t find “${choice.requestedName}” in this snapshot. Choose a skill from the suggestions or check the spelling.`;
  }
  const locked = ranking.locked;
  if (locked?.weapon === "not-usable") {
    const requirement = locked.weaponSource === "gem-text" ? weaponRequirements?.get(locked.id) : undefined;
    return requirement === undefined
      ? `${locked.name} can’t be used with the selected equipment. Choose different equipment or change the Main Skill.`
      : `${locked.name} can’t be used with the selected equipment. Its weapon requirement is ${requirement}.`;
  }
  return locked?.warnings.find((warning) => warning.startsWith("CONFLICT:"));
}

/** The problem of one field in the last preview. path is the place of the field in the build intent. */
export function issueFor(
  submission: Submission,
  path: string,
  weaponRequirements?: ReadonlyMap<string, string>,
): string | undefined {
  if (submission.status === "invalid") return submission.errors.find((error) => error.path === path)?.message;
  if (submission.status !== "ready") return undefined;
  if (path === "target.mainSkill.requestedName") return mainSkillIssue(submission.result, weaponRequirements);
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
