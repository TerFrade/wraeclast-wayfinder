// The format of the page file "tree-data.json". read.ts makes it, and tree.ts makes the tree of one character from it.
// This file imports only zod, so the page can load it with the tree code.
import { z } from "zod";

/** Change it when the format or the meaning of a field changes. */
export const TREE_DATA_VERSION = "1.0";

const id = z.number().int();
const text = z.string();
const position = z.number();

export const NODE_KINDS = ["start", "ascendancyStart", "small", "attribute", "notable", "keystone", "jewel", "mastery"] as const;

/** The parts of a node that a class or an ascendancy can replace. */
const content = {
  name: text,
  /** The game text without link marks. One entry can have more than one line. */
  stats: z.array(text),
  kind: z.enum(NODE_KINDS),
  /** The place of the picture in the list "icons", or "masteryIcons" for a mastery picture. */
  icon: z.number().int().min(0).optional(),
};

const node = z.strictObject({
  id,
  ...content,
  x: position,
  y: position,
  /** The ascendancy that owns the node. Not given: the main tree. */
  ascendancyId: text.optional(),
  /** The node needs these nodes or options, and this ascendancy. */
  lock: z.strictObject({ nodes: z.array(id).min(1), ascendancyId: text.optional() }).optional(),
  /** The node costs no point. */
  free: z.literal(true).optional(),
  /** The node is one of the options of this node. */
  optionOf: id.optional(),
  /** The player selects one of these options in the node. */
  options: z.array(z.strictObject({ id, name: text, stats: z.array(text) })).min(1).optional(),
  /** The node changes the number of points. The rules do not count these points. */
  points: z.enum(["more", "weaponSet"]).optional(),
  /** Other nodes do not need a connection to the start when this node is allocated. */
  freesOthers: z.literal(true).optional(),
});

const link = z.strictObject({
  from: id,
  to: id,
  /** The line is an arc around this point. Not given: the line is straight. */
  centre: z.tuple([position, position]).optional(),
  /** The game does not show the line. The connection still counts. */
  hidden: z.literal(true).optional(),
});

const replacement = z.strictObject({ place: id, id, ...content });
const frame = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const picture = z.strictObject({ file: text, frame });

export const treeDataSchema = z.strictObject({
  schemaVersion: z.literal(TREE_DATA_VERSION),
  /** The commit of the snapshot of the official tree. */
  commit: text,
  nodes: z.array(node).min(1),
  links: z.array(link).min(1),
  classes: z.array(z.strictObject({
    name: text,
    start: id,
    replacements: z.array(replacement),
    /** Marauder and Templar have no picture in the snapshot. */
    picture: picture.optional(),
  })).min(1),
  ascendancies: z.array(z.strictObject({
    id: text,
    name: text,
    className: text,
    /** The ascendancy that owns the nodes. Abyssal Lich uses the nodes of Lich. */
    nodesOf: text,
    replacements: z.array(replacement),
    picture: picture.optional(),
  })),
  art: z.strictObject({
    /** The size of one pixel of the art in tree units. */
    unitsPerPixel: z.number().positive(),
    background: text,
    circle: picture,
    frames: z.strictObject({ file: text, frames: z.record(text, frame) }),
    icons: z.strictObject({ file: text, frames: z.array(frame) }),
    masteryIcons: z.strictObject({ file: text, frames: z.array(frame) }),
  }),
});

export type TreeData = z.infer<typeof treeDataSchema>;
export type TreeDataNode = z.infer<typeof node>;
export type TreeDataLink = z.infer<typeof link>;
export type TreeReplacement = z.infer<typeof replacement>;
export type TreeNodeKind = (typeof NODE_KINDS)[number];
/** The left side, the top, the width and the height of a picture in its file, in pixels. */
export type ArtFrame = z.infer<typeof frame>;
export type TreePicture = z.infer<typeof picture>;
