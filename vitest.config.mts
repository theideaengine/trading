import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Logic only: the route handlers are request/response glue with no test harness in
      // this app; including them halves the percentage without changing the confidence.
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/prisma.ts", "src/lib/redis.ts"],
      reporter: ["text-summary"],
      // Measured: lines 53.3 / statements 52.8 / functions 52.8 / branches 48.1. The floor sits a
      // few points under the measured value so a drop fails `npm run test:coverage`.
      // Raise it as the services get tests.
      thresholds: { lines: 52, statements: 51, functions: 50, branches: 45 },
    },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
});
