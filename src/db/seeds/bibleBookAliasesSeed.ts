import { db, pool } from "../index.js";
import { bibleBookAliases } from "../schema/index.js";
import { bibleBookAliases as aliasData } from "../../config/bibleBookAliases.config.js";

async function seedBookAliases() {
  console.log("Seeding book abbreviation aliases...");
  const rows = aliasData.flatMap(([bookId, aliases]) => aliases.map((alias) => ({ bookId, alias })));
  await db.insert(bibleBookAliases).values(rows).onConflictDoNothing();
  console.log(`Seeded ${rows.length} book aliases.`);
  await pool.end();
}

seedBookAliases().catch((err) => {
  console.error("Failed to seed book aliases:", err);
  process.exit(1);
});