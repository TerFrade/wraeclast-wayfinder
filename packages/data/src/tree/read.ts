// Makes the page file of the passive tree from the official tree (ggg-skilltree) and the frames of its art.
// It has no file access. load.ts reads the files. An invalid reference stops the data build.
import { z } from "zod";
import { withoutLinkMarks } from "../preview/browser.js";
import { treeData as treeFile } from "../schemas/ggg-skilltree.js";
import { bool, num, str, strArray } from "../schemas/types.js";
import { TREE_DATA_VERSION, treeDataSchema, type ArtFrame, type TreeData, type TreeDataLink, type TreeDataNode, type TreeNodeKind, type TreePicture, type TreeReplacement } from "./schema.js";

/** The class and the ascendancies that the character form offers. */
export interface OfferedCharacters {
  classes: readonly { name: string }[];
  ascendancies: readonly { id: string; name: string; className: string; overridesAscendancyId: string | null }[];
}

export interface ArtFrames {
  file: string;
  frames: Readonly<Record<string, ArtFrame>>;
}

export interface TreeArt {
  frame: ArtFrames;
  icons: ArtFrames;
  masteryIcons: ArtFrames;
  circle: ArtFrames;
  /** The file of the small background picture. */
  background: string;
  /** The key is the name of the class. */
  classes: Readonly<Record<string, ArtFrames>>;
  unitsPerPixel: number;
}

const kindFields = {
  isNotable: bool.optional(),
  isKeystone: bool.optional(),
  isMastery: bool.optional(),
  isJewelSocket: bool.optional(),
  isAscendancyStart: bool.optional(),
  isGenericAttribute: bool.optional(),
  classStartIndex: z.array(num).optional(),
  activeEffectImage: str.optional(),
};
const content = { ...kindFields, name: str, icon: str, stats: strArray };
const sourceNode = z.looseObject({
  ...content,
  skill: num,
  group: num,
  orbit: num,
  x: num,
  y: num,
  out: strArray,
  in: strArray,
  connections: z.array(z.looseObject({ to: str, orbit: num, orbitX: num.optional(), orbitY: num.optional() })).optional(),
  ascendancyId: str.optional(),
  isBlighted: bool.optional(),
  isFree: bool.optional(),
  hideConnection: bool.optional(),
  isMultipleChoiceOption: bool.optional(),
  multipleChoiceParent: num.optional(),
  variantEffects: z.array(z.looseObject({ effect: num, stats: strArray })).optional(),
  grantedPassivePoints: num.optional(),
  weaponPassivePointsGranted: num.optional(),
  unlockConstraint: z.looseObject({ nodes: z.array(num).min(1), ascendancy: str.optional() }).optional(),
});
const sourceOverride = z.looseObject({ ...content, skill: num });
/** An empty list in the source means "no replacement". */
const overridePairs = z.union([z.array(z.never()).transform(() => ({})), z.record(str, num)]).optional();
const sourceClass = z.looseObject({ name: str, overridePairs, ascendancies: z.array(z.looseObject({ id: str, overridePairs })) });

type SourceNode = z.infer<typeof sourceNode>;
type SourceOverride = z.infer<typeof sourceOverride>;
type Content = Pick<TreeDataNode, "name" | "stats" | "kind" | "icon">;

/**
 * Two pairs of Druid name a place that is not in the tree of commit 1a72b08b (VERIFIED DATA): "Skill Speed while Shapeshifted" and "Armour and Energy Shield".
 * They replace nothing, so the tree leaves them out. Each other pair without a place stops the build.
 */
export const PAIRS_WITHOUT_PLACE: ReadonlySet<string> = new Set(["Druid 19680 40837", "Druid 55194 57601"]);

/** The text of a node that lets the player allocate nodes that have no connection to the start (Entwined Realities). */
const FREES_OTHERS = /can be allocated without being connected to your tree/i;

/** The greatest difference between the distances of the two ends of an arc to its centre. */
const ARC_TOLERANCE = 1;

const FRAME_NAMES: Readonly<Record<string, string>> = {
  small: "PSSkillFrame",
  notable: "NotableFrameUnallocated",
  keystone: "KeystoneFrameUnallocated",
  jewel: "JewelFrameUnallocated",
  ascendancySmall: "AscendancyFrameNormalUnallocated",
  ascendancyNotable: "AscendancyFrameNotableUnallocated",
  ascendancyChoice: "AscendancyFrameMultichoiceUnallocated",
  ascendancyStart: "AscendancyStartNode",
  oracleSmall: "OracleFrameUnallocated",
  oracleNotable: "OracleFrameNotableUnallocated",
};

const cleanText = (text: string): string => withoutLinkMarks(text.replace(/<[a-z]+>\{([^{}]*)\}/g, "$1")).trim();
const cleanTexts = (texts: readonly string[]): string[] => texts.map(cleanText).filter((text) => text !== "");

function fail(message: string): never {
  throw new Error(`The passive tree data is not valid: ${message}`);
}

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  return fail(`${what}: ${issue.path.join(".")}: ${issue.message}`);
}

function kindOf(node: SourceNode | SourceOverride): TreeNodeKind {
  if (node.classStartIndex !== undefined) return "start";
  if (node.isAscendancyStart) return "ascendancyStart";
  if (node.isMastery) return "mastery";
  if (node.isKeystone) return "keystone";
  // One node of Lich is a notable and a jewel socket. Its use is the socket.
  if (node.isJewelSocket) return "jewel";
  if (node.isNotable) return "notable";
  return node.isGenericAttribute ? "attribute" : "small";
}

/** Collects the frames that the nodes use. Each frame is in the list one time. */
function frameList(art: ArtFrames): { frames: ArtFrame[]; indexOf: (key: string, owner: string) => number } {
  const frames: ArtFrame[] = [];
  const indexes = new Map<string, number>();
  return {
    frames,
    indexOf: (key, owner) => {
      const known = indexes.get(key);
      if (known !== undefined) return known;
      const frame = art.frames[key] ?? fail(`${owner} needs the picture "${key}", but ${art.file} does not have it.`);
      indexes.set(key, frames.length);
      return frames.push(frame) - 1;
    },
  };
}

export function readTree(raw: unknown, commit: string, offered: OfferedCharacters, art: TreeArt): TreeData {
  const file = parse(treeFile, raw, "data.json");
  const nodes = new Map(Object.entries(file.nodes).filter(([key]) => key !== "root").map(([key, node]) => [key, parse(sourceNode, node, `node ${key}`)] as const));
  const overrides = new Map(Object.entries(file.skillOverrides).map(([key, node]) => [Number(key), parse(sourceOverride, node, `replacement ${key}`)] as const));
  for (const [key, { skill }] of nodes) if (key !== String(skill)) fail(`the node with the key ${key} has the ID ${skill}.`);

  const nodeOf = (id: string | number, owner: string): SourceNode => nodes.get(String(id)) ?? fail(`${owner} names the node ${id}, but the tree does not have it.`);
  const overrideOf = (id: number, owner: string): SourceOverride => overrides.get(id) ?? fail(`${owner} names the replacement ${id}, but skillOverrides does not have it.`);

  const icons = frameList(art.icons);
  const masteryIcons = frameList(art.masteryIcons);
  const contentOf = (node: SourceNode | SourceOverride): Content => {
    const kind = kindOf(node);
    const owner = `the node ${node.skill}`;
    const icon = kind === "start" || kind === "ascendancyStart" || kind === "jewel" ? undefined
      : kind === "mastery" ? masteryIcons.indexOf(`masteryEffectInactive:${node.activeEffectImage}`, owner)
      : icons.indexOf(`${kind === "keystone" ? "keystone" : kind === "notable" ? "notable" : "normal"}Inactive:${node.icon}`, owner);
    return { name: cleanText(node.name), stats: cleanTexts(node.stats), kind, ...(icon === undefined ? {} : { icon }) };
  };

  const ascendancies = offered.ascendancies.map((one) => ({ ...one, nodesOf: one.overridesAscendancyId ?? one.id }));
  const owners = new Set(ascendancies.map(({ nodesOf }) => nodesOf));
  const optionHosts = new Set([...nodes.values()].flatMap(({ variantEffects = [] }) => variantEffects.map(({ effect }) => effect)));
  /** The nodes that no character of the page can see, and the quest rewards, which the campaign state has. */
  const onTree = (node: SourceNode): boolean =>
    node.isBlighted !== true && (node.ascendancyId === undefined ? node.isFree !== true : owners.has(node.ascendancyId));

  const pageNodes = [...nodes.values()].filter(onTree).map((node): TreeDataNode => {
    const owner = `the node ${node.skill}`;
    const { unlockConstraint: lock, variantEffects, multipleChoiceParent: parent } = node;
    for (const id of lock?.nodes ?? []) if (!nodes.has(String(id)) && !optionHosts.has(id)) fail(`the lock of ${owner} names the node ${id}, but the tree and the options do not have it.`);
    if (node.isMultipleChoiceOption === true && parent === undefined) fail(`${owner} is an option, but it names no parent.`);
    if (parent !== undefined) nodeOf(parent, owner);
    return {
      id: node.skill,
      ...contentOf(node),
      x: node.x,
      y: node.y,
      ...(node.ascendancyId === undefined ? {} : { ascendancyId: node.ascendancyId }),
      ...(lock === undefined ? {} : { lock: { nodes: lock.nodes, ...(lock.ascendancy === undefined ? {} : { ascendancyId: lock.ascendancy }) } }),
      ...(node.isFree === true ? { free: true as const } : {}),
      ...(parent === undefined ? {} : { optionOf: parent }),
      ...(variantEffects === undefined ? {} : { options: variantEffects.map(({ effect, stats }) => ({ id: effect, name: cleanText(overrideOf(effect, owner).name), stats: cleanTexts(stats) })) }),
      ...(node.weaponPassivePointsGranted !== undefined ? { points: "weaponSet" as const } : (node.grantedPassivePoints ?? 0) > 0 ? { points: "more" as const } : {}),
      ...(node.stats.some((text) => FREES_OTHERS.test(text)) ? { freesOthers: true as const } : {}),
    };
  });

  const links: TreeDataLink[] = [];
  for (const [key, from] of nodes) {
    const owner = `the node ${key}`;
    for (const id of from.in) if (!nodeOf(id, owner).out.includes(key) && id !== "root") fail(`${owner} has a connection from ${id}, but ${id} has no connection to ${key}.`);
    for (const { to } of from.connections ?? []) {
      const other = nodeOf(to, owner);
      if (!from.out.includes(to) && !other.out.includes(key)) fail(`${owner} has a line to ${to}, but no connection.`);
    }
    for (const id of from.out) {
      const to = nodeOf(id, owner);
      if (!to.in.includes(key)) fail(`${owner} has a connection to ${id}, but ${id} has no connection from ${key}.`);
      // A mastery is only a picture. The connection of a class start to an ascendancy start has no use: each tree has its own start.
      if (!onTree(from) || !onTree(to) || from.isMastery || to.isMastery) continue;
      const betweenTrees = from.ascendancyId !== to.ascendancyId;
      if (betweenTrees && (from.isAscendancyStart || to.isAscendancyStart)) continue;
      const line = from.connections?.find((one) => one.to === id) ?? to.connections?.find((one) => one.to === key);
      const group = file.groups[String(from.group)] ?? fail(`${owner} names the group ${from.group}, but the tree does not have it.`);
      // VERIFIED DATA: a line with a point is an arc around it. A line without an entry is an arc around the group for two nodes on the same orbit.
      // An entry without a point is a straight line, also on the same orbit. Path of Building has the same 85 straight lines (COMMUNITY EVIDENCE).
      const centre: [number, number] | undefined =
        line?.orbitX !== undefined && line.orbitY !== undefined ? [line.orbitX, line.orbitY]
        : line === undefined && from.group === to.group && from.orbit === to.orbit && from.orbit !== 0 ? [group.x, group.y]
        : undefined;
      if (centre !== undefined) {
        const [a, b] = [from, to].map(({ x, y }) => Math.hypot(x - centre[0], y - centre[1])) as [number, number];
        if (Math.abs(a - b) > ARC_TOLERANCE) fail(`the line from ${key} to ${id} is not an arc around its centre.`);
      }
      const hidden = from.hideConnection === true || to.hideConnection === true || betweenTrees;
      links.push({ from: from.skill, to: to.skill, ...(centre === undefined ? {} : { centre }), ...(hidden ? { hidden: true as const } : {}) });
    }
  }

  const sourceClasses = file.classes.map((one) => parse(sourceClass, one, `the class ${one.name}`));
  const replacements = (owner: string, pairs: Readonly<Record<string, number>> = {}): TreeReplacement[] =>
    Object.entries(pairs).flatMap(([place, id]) => {
      const override = overrideOf(id, owner);
      if (!nodes.has(place) && PAIRS_WITHOUT_PLACE.has(`${owner} ${place} ${id}`)) return [];
      nodeOf(place, owner);
      return [{ place: Number(place), id, ...contentOf(override) }];
    });
  const pictureOf = (className: string, index: number): { picture?: TreePicture } => {
    const pictures = art.classes[className];
    if (pictures === undefined) return {};
    const key = `class${className}:Class${index}`;
    return { picture: { file: pictures.file, frame: pictures.frames[key] ?? fail(`${pictures.file} does not have the picture "${key}".`) } };
  };
  const classOf = (name: string): { index: number; source: (typeof sourceClasses)[number] } => {
    const index = sourceClasses.findIndex((one) => one.name === name);
    return index < 0 ? fail(`the page offers the class ${name}, but the tree does not have it.`) : { index, source: sourceClasses[index]! };
  };

  return parse(treeDataSchema, {
    schemaVersion: TREE_DATA_VERSION,
    commit,
    nodes: pageNodes,
    links,
    classes: offered.classes.map(({ name }) => {
      const { index, source } = classOf(name);
      const starts = pageNodes.filter(({ id }) => nodeOf(id, name).classStartIndex?.includes(index));
      if (starts.length !== 1) fail(`the class ${name} has ${starts.length} start places.`);
      return { name, start: starts[0]!.id, replacements: replacements(name, source.overridePairs), ...pictureOf(name, 0) };
    }),
    ascendancies: ascendancies.map(({ id, name, className, nodesOf }) => {
      const index = classOf(className).source.ascendancies.findIndex((one) => one.id === id);
      if (index < 0) fail(`the page offers the ascendancy ${id}, but the class ${className} does not have it.`);
      if (pageNodes.filter((node) => node.ascendancyId === nodesOf && node.kind === "ascendancyStart").length !== 1) fail(`the ascendancy ${id} does not have one start place.`);
      return { id, name, className, nodesOf, replacements: replacements(id, classOf(className).source.ascendancies[index]!.overridePairs), ...pictureOf(className, index + 1) };
    }),
    art: {
      unitsPerPixel: art.unitsPerPixel,
      background: art.background,
      circle: { file: art.circle.file, frame: art.circle.frames["startNode:MainCircle"] ?? fail(`${art.circle.file} does not have the middle circle.`) },
      frames: {
        file: art.frame.file,
        frames: Object.fromEntries(Object.entries(FRAME_NAMES).map(([key, name]) => [key, art.frame.frames[`frame:${name}`] ?? fail(`${art.frame.file} does not have the frame "${name}".`)])),
      },
      icons: { file: art.icons.file, frames: icons.frames },
      masteryIcons: { file: art.masteryIcons.file, frames: masteryIcons.frames },
    },
  }, "tree-data.json");
}
