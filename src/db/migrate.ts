import { join } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, closeDb } from "./client.js";

const migrationsFolder = join(process.cwd(), "src", "db", "migrations");

await migrate(db, { migrationsFolder });
await closeDb();
