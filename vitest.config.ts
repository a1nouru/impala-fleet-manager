import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    // Scoped to bank-slip: other lib/ tests (if any) use node:test, not vitest.
    include: ["lib/*.test.ts", "lib/bank-slip/**/*.test.ts", "lib/drivers/**/*.test.ts", "lib/loans/**/*.test.ts"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
});
