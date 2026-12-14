import { db } from "../../db/index.js";
import { bibleBookAliases, bibleBooks } from "../../db/schema/index.js";
import { eq, sql, inArray } from "drizzle-orm";
import { bookIdByAlias } from "../../config/bibleBookAliases.config.js";


export async function resolveBooksByAlias(
  normalizedTokens: string[]
): Promise<Map<string, { bookId: string; bookName: string }>> {
  if (normalizedTokens.length === 0) return new Map();

  const aliasRows = await db
    .select({ token: bibleBookAliases.alias, bookId: bibleBookAliases.bookId, bookName: bibleBooks.name })
    .from(bibleBookAliases)
    .innerJoin(bibleBooks, eq(bibleBookAliases.bookId, bibleBooks.id))
    .where(inArray(bibleBookAliases.alias, normalizedTokens));

  const nameRows = await db
    .select({ token: sql<string>`lower(${bibleBooks.name})`, bookId: bibleBooks.id, bookName: bibleBooks.name })
    .from(bibleBooks)
    .where(inArray(sql`lower(${bibleBooks.name})`, normalizedTokens));

  const map = new Map<string, { bookId: string; bookName: string }>();
  for (const row of [...aliasRows, ...nameRows]) {
    map.set(row.token, { bookId: row.bookId, bookName: row.bookName });
  }

  const missingAliasIds = [...new Set(
    normalizedTokens
      .filter((token) => !map.has(token))
      .map((token) => bookIdByAlias.get(token))
      .filter((bookId): bookId is string => bookId !== undefined)
  )];
  if (missingAliasIds.length > 0) {
    const fallbackRows = await db
      .select({ bookId: bibleBooks.id, bookName: bibleBooks.name })
      .from(bibleBooks)
      .where(inArray(bibleBooks.id, missingAliasIds));
    const fallbackById = new Map(fallbackRows.map((row) => [row.bookId, row]));
    for (const token of normalizedTokens) {
      if (map.has(token)) continue;
      const bookId = bookIdByAlias.get(token);
      const row = bookId ? fallbackById.get(bookId) : undefined;
      if (row) map.set(token, { bookId: row.bookId, bookName: row.bookName });
    }
  }

  return map;
}

export async function resolveBookByAlias(normalizedToken: string): Promise<{ bookId: string; bookName: string } | null> {
  const rows = await resolveBooksByAlias([normalizedToken]);
  return rows.get(normalizedToken) ?? null;
}

export async function addBookAlias(bookId: string, alias: string) {
  const [row] = await db.insert(bibleBookAliases).values({ bookId, alias: alias.toLowerCase() }).onConflictDoNothing().returning();
  return row;
}