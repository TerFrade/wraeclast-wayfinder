import { defineConfig } from "vitest/config";

// Many tests and hooks read the full snapshot set or start git. They can take more than the default limits (5 s for a test, 10 s for a hook).
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
