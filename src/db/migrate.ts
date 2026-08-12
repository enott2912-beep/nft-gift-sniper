import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, closeDb } from "./client.js";

await migrate(db, { migrationsFolder: "src/db/migrations" });
await closeDb();
