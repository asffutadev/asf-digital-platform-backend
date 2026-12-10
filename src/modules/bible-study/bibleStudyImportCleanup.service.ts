import { and, eq, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { env } from "../../config/env.config.js";
import { db } from "../../db/index.js";
import { bibleStudyImports, mediaAssets, systemEvents } from "../../db/schema/index.js";
import { mediaProvider } from "../media/providers/index.js";

const cleanupStatuses = ["processing", "pending_review", "rejected"] as const;
const cleanupBatchSize = 100;

export async function cleanupExpiredBibleStudyImports(now = new Date()) {
  const retentionCutoff = new Date(
    now.getTime() - env.BIBLE_STUDY_IMPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );
  const candidates = await db
    .select({ id: bibleStudyImports.id })
    .from(bibleStudyImports)
    .where(and(
      inArray(bibleStudyImports.status, [...cleanupStatuses]),
      isNull(bibleStudyImports.acceptedSeriesId),
      or(
        lte(bibleStudyImports.expiresAt, now),
        and(isNull(bibleStudyImports.expiresAt), lte(bibleStudyImports.createdAt, retentionCutoff))
      )
    ))
    .limit(cleanupBatchSize);

  let cleaned = 0;
  for (const candidate of candidates) {
    const action = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bibleStudyImports)
        .where(eq(bibleStudyImports.id, candidate.id))
        .limit(1)
        .for("update");

      if (!row || row.status === "accepted" || row.acceptedSeriesId || !cleanupStatuses.includes(row.status as typeof cleanupStatuses[number])) {
        return "skipped" as const;
      }

      const retentionElapsed = row.expiresAt
        ? row.expiresAt <= now
        : row.createdAt <= retentionCutoff;
      if (!retentionElapsed) return "skipped" as const;

      let documentAction = "none";
      if (row.archivePublicId) {
        const [asset] = await tx
          .select({ id: mediaAssets.id })
          .from(mediaAssets)
          .where(eq(mediaAssets.publicId, row.archivePublicId))
          .limit(1);
        const [otherImport] = await tx
          .select({ id: bibleStudyImports.id })
          .from(bibleStudyImports)
          .where(and(
            eq(bibleStudyImports.archivePublicId, row.archivePublicId),
            ne(bibleStudyImports.id, row.id)
          ))
          .limit(1);

        if (asset || otherImport) {
          documentAction = "retained_referenced";
        } else if (row.archiveProvider === "cloudinary") {
          await mediaProvider.delete(row.archivePublicId, "raw");
          documentAction = "deleted_unreferenced";
        } else {
          documentAction = "retained_unsupported_provider";
        }
      }

      await tx
        .update(bibleStudyImports)
        .set({
          status: "expired",
          extractedPayload: {},
          reviewedPayload: null,
          archiveProvider: null,
          archivePublicId: null,
          archiveUrl: null,
          archiveFormat: null,
          archiveBytes: null,
          updatedAt: now,
        })
        .where(eq(bibleStudyImports.id, row.id));

      await tx.insert(systemEvents).values({
        component: "Bible Study Import Cleanup",
        severity: "Success",
        event: "Abandoned import cleaned",
        message: `Expired unaccepted import ${row.id}; document action: ${documentAction}.`,
        details: JSON.stringify({ importId: row.id, documentAction }),
      });

      return "cleaned" as const;
    });
    if (action === "cleaned") cleaned++;
  }

  return cleaned;
}
