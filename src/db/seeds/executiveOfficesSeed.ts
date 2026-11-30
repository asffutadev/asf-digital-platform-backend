import "dotenv/config";
import pg from "pg";
import { canonicalExecutiveOffices } from "../../config/executiveOffices.config.js";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  console.log("host:", new URL(url).hostname);

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const office of canonicalExecutiveOffices) {
      await client.query(
        "insert into executive_offices (id, name) values ($1, $2) on conflict (id) do nothing",
        [office.id, office.name]
      );
    }
    const result = await client.query("select count(*) as offices from executive_offices");
    console.log(result.rows);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});

