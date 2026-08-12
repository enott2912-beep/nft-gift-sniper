import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: ["./src/db/schema/listings.ts", "./src/db/schema/purchases.ts", "./src/db/schema/rules.ts"],
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://sniper:sniper@localhost:5432/nft_sniper",
  },
});
