import { defineConfig } from "vitest/config";

// Many tests read the full snapshot set or start git. These tests can take more than the default 5 s.
export default defineConfig({ test: { testTimeout: 60_000 } });
