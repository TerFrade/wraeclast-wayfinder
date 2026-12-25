import type { makeFilters } from "../../data/src/blueprint/filters.js";
import type { MappedIntent } from "../../data/src/intent/map.js";
import { requirementTextOf, weaponTextOf, type PreviewData } from "../../data/src/preview/browser.js";
import { OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";

type Filters = ReturnType<typeof makeFilters>;

/** What the selected main skill and equipment mean for the equipment fields. offHand is the text of the off-hand field. */
export function checkEquipment(
  offHand: string,
  mapped: MappedIntent | undefined,
  data: PreviewData | undefined,
  filters: Filters | undefined,
  labels: ReadonlyMap<string, string>,
) {
  const mainSkill = mapped && filters?.lockedSkill(mapped.hard.mainSkill);
  const requirement = mainSkill && data && requirementTextOf(mainSkill.id, data.rules);
  const pair = mapped?.hard.equipmentPair ?? null;
  const weaponId = mapped?.hard.weapon.resolvedId ?? null;
  const offHandId = mapped?.hard.offHand?.resolvedId ?? null;
  const noOffHandText = !offHand.trim();
  const answer =
    mainSkill && (noOffHandText || offHandId !== null)
      ? filters?.lockedAnswerOf(mainSkill, weaponId, offHandId, pair)
      : undefined;
  const hollowPalm = Boolean(mainSkill && noOffHandText && filters?.mayUseHollowPalm(mainSkill, weaponId, offHandId));
  const conflict =
    pair?.state === "conflict"
      ? `Equipment conflict. ${pair.message ?? "These items cannot be used together."}`
      : answer?.state === "not-usable" && pair?.state !== "warning" && mainSkill
        ? `Equipment conflict. ${labels.get(mainSkill.id) ?? mainSkill.displayName} cannot use the selected equipment under the current weapon rules.${requirement ? ` Requires ${requirement}.` : ""}`
        : undefined;
  /** What the data says about the unknown answer. Equipment in conflict keeps the general notice. */
  const known =
    mainSkill && data && answer?.state === "unknown" && !hollowPalm && pair?.state !== "conflict"
      ? weaponTextOf(mainSkill.id, answer.state, { weaponId, offHandId }, data)
      : undefined;
  const unknownNotice =
    known === undefined
      ? "Skill compatibility is uncertain with this equipment. The preview does not check passive, ascendancy or gear effects."
      : known.isNeutral
        ? undefined
        : known.text;
  const notice =
    pair?.state === "warning"
      ? (pair.message ?? "Equipment compatibility is uncertain.")
      : hollowPalm
        ? "Unarmed use may be possible with Hollow Palm Technique and both hand slots empty. This preview does not check passive allocation."
        : answer?.state === "unknown"
          ? unknownNotice
          : undefined;
  return {
    pair,
    weaponId,
    offHandId,
    /** The field that shows the conflict or the notice. */
    field: offHandId === null ? ("weapon" as const) : ("offHand" as const),
    conflict,
    notice,
    /** The weapon that the main skill needs, when no other text says it. */
    requirement: conflict === undefined && !hollowPalm && (known === undefined || notice !== known.text) ? requirement : undefined,
    ...weaponMenus(mainSkill || undefined, data, filters),
  };
}

/** The entries of the two equipment menus. The weapons that the main skill can use for certain come first. */
function weaponMenus(
  mainSkill: Parameters<Filters["answerOf"]>[0] | undefined,
  data: PreviewData | undefined,
  filters: Filters | undefined,
) {
  const types = (data?.objects.weaponTypes ?? []).filter(({ inGame }) => inGame.state !== "not-in-game");
  const names = types.map(({ id, name }) => name ?? id);
  const preferred = new Set(
    types
      .filter(({ id }) => {
        const answer = mainSkill && filters?.answerOf(mainSkill, id, null, null);
        return (
          answer?.state === "usable" &&
          answer.pair === undefined &&
          (answer.source === "gem-text" || answer.source === "pob" || answer.source === "base-item")
        );
      })
      .map(({ id, name }) => name ?? id),
  );
  const others = names.filter((name) => !preferred.has(name));
  return {
    weapons: [...preferred, ...new Set(others)],
    weaponDivider: preferred.size > 0 ? others[0] : undefined,
    offHands: [...new Set([...names, ...OFF_HAND_ITEM_IDS])],
  };
}
