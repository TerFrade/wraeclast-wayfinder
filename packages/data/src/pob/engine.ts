// Starts one Path of Building (PoB) process and sends it requests, with a time limit for each step.

import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { engineDir, verifyEngine } from "./engine-files.js";
import type { HostReply, HostRequest } from "./engine-host.js";

export interface EngineLimits {
  startMs: number;
  calculationMs: number;
}
/** The limits of decision 5 of docs/phases/04.6-brief.md. */
export const ENGINE_LIMITS: EngineLimits = { startMs: 120_000, calculationMs: 30_000 };
/** The end of the PoB console output, for an error message. */
const LOG_LENGTH = 4_000;

export interface Engine {
  startMs: number;
  /** The temporary folder of the process. It goes away when the process ends. */
  userDir: string;
  /** The highest working set of the process until now. */
  peakMemoryBytes: () => number;
  /** Requests must run one after the other. After a time limit the process ends, and each later request gives an error. */
  request: (method: string, input: unknown) => Promise<unknown>;
  stop: () => Promise<void>;
}

/** Check the PoB files, start the process and wait until PoB is ready. */
export async function startEngine(limits: EngineLimits = ENGINE_LIMITS): Promise<Engine> {
  const dir = engineDir();
  verifyEngine(dir);
  const userDir = mkdtempSync(join(tmpdir(), "wayfinder-pob-")).replaceAll("\\", "/");
  const started = performance.now();
  // PoB reads some environment variables. The process gets only the ones that Windows needs, and the temporary folder.
  const child = fork(
    fileURLToPath(new URL("./engine-host.ts", import.meta.url)),
    [join(dir, "runtime", "lua51.dll"), fileURLToPath(new URL("./engine.lua", import.meta.url)), userDir],
    {
      cwd: join(dir, "src"),
      env: { SystemRoot: process.env.SystemRoot, TEMP: userDir, TMP: userDir, USERPROFILE: userDir },
      execArgv: ["--disable-warning=ExperimentalWarning"],
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    },
  );
  let log = "";
  const keep = (chunk: Buffer): void => {
    log = (log + chunk.toString("utf8")).slice(-LOG_LENGTH);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let ended = false;
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => {
      ended = true;
      resolve();
    }),
  );

  let peakMemoryBytes = 0;
  const stop = async (): Promise<void> => {
    child.kill();
    await closed;
    rmSync(userDir, { recursive: true, force: true });
  };
  const reply = (limitMs: number, step: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const finish = (action: () => void): void => {
        clearTimeout(timer);
        child.off("message", onMessage).off("close", onClose).off("error", onError);
        action();
      };
      const fail = (reason: string): void => finish(() => reject(new Error(`${step}: ${reason}\nPoB output:\n${log}`)));
      const onMessage = (message: unknown): void => {
        const result = message as HostReply;
        if (!result.ok) return fail(result.error);
        peakMemoryBytes = result.peakMemoryBytes;
        finish(() => resolve(result.output));
      };
      const onClose = (code: number | null): void => fail(`the PoB process ended with code ${code}`);
      const onError = (error: Error): void => fail(String(error));
      const timer = setTimeout(() => {
        // First end the process and delete its folder, and then give the error.
        child.off("close", onClose);
        void stop().then(() => fail(`the time limit of ${limitMs / 1000} seconds is over`), onError);
      }, limitMs);
      child.on("message", onMessage).on("close", onClose).on("error", onError);
    });

  try {
    await reply(limits.startMs, "PoB start");
  } catch (error) {
    await stop();
    throw error;
  }
  return {
    startMs: performance.now() - started,
    userDir,
    peakMemoryBytes: () => peakMemoryBytes,
    request: async (method, input) => {
      if (ended) throw new Error(`PoB ${method}: the PoB process has ended.`);
      const answer = reply(limits.calculationMs, `PoB ${method}`);
      child.send({ method, input: JSON.stringify(input) } satisfies HostRequest);
      return JSON.parse(await answer) as unknown;
    },
    stop,
  };
}
