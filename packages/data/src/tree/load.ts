// Reads the passive tree and its art from the pinned snapshot.
import { z } from "zod";
import type { ObjectSet } from "../objects/schemas.js";
import { readSnapshotFile, readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { readTree, type ArtFrames, type TreeArt } from "./read.js";
import type { TreeData } from "./schema.js";

const GGG = "ggg-skilltree";
const BACKGROUND = "background.webp";

const frameFile = z.looseObject({
  frames: z.record(z.string(), z.looseObject({ frame: z.looseObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }) })),
  meta: z.looseObject({ image: z.string(), scale: z.string() }),
});

export interface LoadedTree {
  data: TreeData;
  /** The names of the art files that the page needs. */
  artFiles: readonly string[];
}

export function loadTree(set: LoadedSnapshotSet, objects: Pick<ObjectSet, "classes" | "ascendancies">): LoadedTree {
  const source = set.sources.find(({ sourceId }) => sourceId === GGG);
  if (source === undefined) throw new Error(`The snapshot set does not have the source ${GGG}.`);
  const has = (name: string): boolean => source.manifest.files.some(({ path }) => path === `assets/${name}`);
  const scales = new Set<number>();
  const frames = (name: string): ArtFrames => {
    const { frames: all, meta } = frameFile.parse(readSnapshotJson(set, GGG, `assets/${name}.json`));
    scales.add(Number(meta.scale));
    return { file: meta.image, frames: Object.fromEntries(Object.entries(all).map(([key, { frame: { x, y, w, h } }]) => [key, [x, y, w, h]])) };
  };
  const pictures = objects.classes.map(({ name }) => [name, `background-${name.toLowerCase()}`] as const).filter(([, file]) => has(`${file}.json`));
  const art: Omit<TreeArt, "unitsPerPixel"> = {
    frame: frames("frame"),
    icons: frames("skills-disabled"),
    masteryIcons: frames("mastery-effect-disabled"),
    circle: frames("group-background"),
    background: BACKGROUND,
    classes: Object.fromEntries(pictures.map(([name, file]) => [name, frames(file)])),
  };
  const [scale] = scales;
  if (scales.size !== 1 || !(scale! > 0)) throw new Error(`The art files of ${GGG} do not have the same scale.`);
  const data = readTree(readSnapshotJson(set, GGG, "data.json"), source.commit, objects, { ...art, unitsPerPixel: 1 / scale! });
  const artFiles = [art.frame, art.icons, art.masteryIcons, art.circle, ...Object.values(art.classes)].map(({ file }) => file);
  return { data, artFiles: [...new Set([BACKGROUND, ...artFiles])] };
}

/** The content of one art file. The store checks its hash. */
export const readTreeArt = (set: LoadedSnapshotSet, file: string): Buffer => readSnapshotFile(set, GGG, `assets/${file}`);
