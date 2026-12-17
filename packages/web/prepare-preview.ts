import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { preparePreviewData } from "../data/src/preview/prepare.js";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.some((arg) => arg !== "--allow-unverified")) {
  console.error("Usage: pnpm build:data [--allow-unverified]");
  process.exitCode = 1;
} else {
  try {
    const data = preparePreviewData({ allowUnverified: args.includes("--allow-unverified") });
    const destination = fileURLToPath(new URL("./public/build/preview-data.json", import.meta.url));
    const temporary = `${destination}.${process.pid}.tmp`;
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(temporary, JSON.stringify(data), "utf8");
    renameSync(temporary, destination);
    console.log("Prepared local preview data at packages/web/public/build/preview-data.json.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
