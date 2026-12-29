// The child process of the Path of Building (PoB) trial. It loads LuaJIT (lua51.dll) with the experimental module node:ffi and runs engine.lua.
// engine.ts starts this file with plain Node. For that reason it imports only Node modules, and types that Node can remove.

import { readFileSync } from "node:fs";
import { dlopen, toBuffer } from "node:ffi";
import { basename } from "node:path";

export interface HostRequest {
  /** The name of a function in the table that engine.lua returns. */
  method: string;
  /** JSON text. */
  input: string;
}

export type HostReply = { ok: true; output: string; peakMemoryBytes: number } | { ok: false; error: string };

const LUA_GLOBALSINDEX = -10002;
const LUA_TSTRING = 4;

const [luaDll, script, userDir] = process.argv.slice(2);
if (luaDll === undefined || script === undefined || userDir === undefined || process.send === undefined) throw new Error("engine.ts must start this file.");

const { functions: lua } = dlopen(luaDll, {
  luaL_newstate: { return: "pointer", arguments: [] },
  luaL_openlibs: { return: "void", arguments: ["pointer"] },
  luaL_loadbuffer: { return: "int32", arguments: ["pointer", "buffer", "uint64", "string"] },
  lua_pcall: { return: "int32", arguments: ["pointer", "int32", "int32", "int32"] },
  lua_pushlstring: { return: "void", arguments: ["pointer", "buffer", "uint64"] },
  lua_getfield: { return: "void", arguments: ["pointer", "int32", "string"] },
  lua_setfield: { return: "void", arguments: ["pointer", "int32", "string"] },
  lua_type: { return: "int32", arguments: ["pointer", "int32"] },
  lua_tolstring: { return: "pointer", arguments: ["pointer", "int32", "buffer"] },
  lua_settop: { return: "void", arguments: ["pointer", "int32"] },
});

const state = lua.luaL_newstate();
if (state === 0n) throw new Error("lua51.dll cannot make a Lua state.");
lua.luaL_openlibs(state);

function pushText(text: string): void {
  const bytes = Buffer.from(text);
  // An empty buffer has no address, so an empty text needs one byte of memory.
  lua.lua_pushlstring(state, bytes.length === 0 ? Buffer.alloc(1) : bytes, BigInt(bytes.length));
}

/** The value at the top of the Lua stack, which must be a text. */
function topText(): string {
  if (lua.lua_type(state, -1) !== LUA_TSTRING) return "Lua gave no text.";
  const length = Buffer.alloc(8);
  const pointer = lua.lua_tolstring(state, -1, length);
  return toBuffer(pointer, Number(length.readBigUInt64LE())).toString("utf8");
}

function call(argumentCount: number, resultCount: number): void {
  if (lua.lua_pcall(state, argumentCount, resultCount, 0) !== 0) throw new Error(topText());
}

function answer(work: () => string): void {
  let reply: HostReply;
  try {
    // On Windows, maxRSS is the highest working set of the process, in KiB.
    reply = { ok: true, output: work(), peakMemoryBytes: process.resourceUsage().maxRSS * 1024 };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  lua.lua_settop(state, 0);
  process.send!(reply);
}

answer(() => {
  const source = readFileSync(script);
  if (lua.luaL_loadbuffer(state, source, BigInt(source.length), `@${basename(script)}`) !== 0) throw new Error(topText());
  pushText(userDir);
  call(1, 1);
  lua.lua_setfield(state, LUA_GLOBALSINDEX, "wayfinder");
  return "";
});

process.on("message", ({ method, input }: HostRequest) =>
  answer(() => {
    lua.lua_getfield(state, LUA_GLOBALSINDEX, "wayfinder");
    pushText(method);
    pushText(input);
    call(2, 1);
    return topText();
  }),
);
