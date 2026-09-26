import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/types/**",
        "src/scripts/**",
        "src/auth/login.ts",
        "src/db/migrate.ts",
        "src/db/check.ts",
        "src/db/client.ts",
        "src/app.ts",
        "src/collector/listing-collector-cli.ts",
        "src/collector/listing-collector.ts",
        "src/strategy/backtest.ts",
        "src/**/index.ts",
        "src/marketplaces/telegram-stars/tl.ts",
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
      },
    },
  },
});
