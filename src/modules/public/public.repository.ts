import { and, asc, count, desc, eq, ne, or, isNull, gt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { announcements, events, mediaAssets } from "../../db/schema/index.js";

const publicProgramFields = {
  id: events.id,
  title: events.title,
  startTime: events.startTime,
  location: events.location,
  description: events.description,
  guestMinister: events.speaker,
  programType: events.category,
  imageUrl: sql<string | null>`COALESCE(${mediaAssets.secureUrl}, ${events.imageUrl})`,
  status: events.status,
};

function publicEventWhere(now: Date) {
  return and(
    eq(events.status, "Active"),
    eq(events.isPublic, true),
    ne(events.category, "Administrative"),
    sql`COALESCE((${events.audience}->>'memberOnly')::boolean, false) = false`,
    sql`COALESCE((${events.audience}->>'executiveOnly')::boolean, false) = false`,
    sql`COALESCE((${events.audience}->>'restricted')::boolean, false) = false`,
    sql`COALESCE(jsonb_array_length(${events.audience}->'gender'), 0) = 0`,
    sql`COALESCE(jsonb_array_length(${events.audience}->'subgroups'), 0) = 0`,
    sql`COALESCE(jsonb_array_length(${events.audience}->'levels'), 0) = 0`,
  );
}

export async function listPublicEvents(
  page: number,
  limit: number,
  filter: "upcoming" | "past" | "all",
) {
  const offset = (page - 1) * limit;
  const now = new Date();
  const baseWhere = publicEventWhere(now);
  const where = filter === "upcoming"
    ? and(baseWhere, sql`${events.startTime} >= ${now}`)!
    : filter === "past"
      ? and(baseWhere, sql`${events.startTime} < ${now}`)!
      : baseWhere!;
  const ordering = filter === "past" ? desc(events.startTime) : asc(events.startTime);
  const [rows, totals] = await Promise.all([
    db.select(publicProgramFields).from(events).leftJoin(mediaAssets, eq(events.imageAssetId, mediaAssets.id))
      .where(where).orderBy(ordering).limit(limit).offset(offset),
    db.select({ count: count() }).from(events).where(where),
  ]);
  return {
    data: rows.map((row) => ({
      ...row,
      status: row.status === "Active" ? "Published" : row.status,
    })),
    total: Number(totals[0]?.count ?? 0),
  };
}

export async function findProgram(id: string) {
  const [row] = await db.select(publicProgramFields).from(events).leftJoin(mediaAssets, eq(events.imageAssetId, mediaAssets.id))
    .where(and(
      eq(events.id, id),
      publicEventWhere(new Date()),
    ))
    .limit(1);
  return row ? { ...row, status: row.status === "Active" ? "Published" : row.status } : null;
}

export async function listPrograms(page: number, limit: number, when: "upcoming" | "past") {
  return listPublicEvents(page, limit, when);
}

export async function getFeaturedPublicEvent() {
  const now = new Date();
  const [row] = await db
    .select(publicProgramFields)
    .from(events)
    .leftJoin(mediaAssets, eq(events.imageAssetId, mediaAssets.id))
    .where(and(
      publicEventWhere(now),
      eq(events.isFeatured, true),
      sql`${events.startTime} >= ${now}`,
    ))
    .orderBy(asc(events.startTime))
    .limit(1);
  return row ? { ...row, status: "Published" } : null;
}

const publicAnnouncementFields = {
  id: announcements.id,
  title: announcements.title,
  message: announcements.message,
  category: announcements.category,
  priority: announcements.priority,
  expiresAt: announcements.expiresAt,
  publishedAt: announcements.publishedAt,
  imageUrl: mediaAssets.secureUrl,
};

function publicAnnouncementWhere() {
  return and(
    or(
      and(
        eq(announcements.status, "Published"),
        or(isNull(announcements.publishAt), sql`${announcements.publishAt} <= ${new Date()}`)!,
      ),
      and(
        eq(announcements.status, "Scheduled"),
        sql`${announcements.publishAt} <= ${new Date()}`,
      ),
    )!,
    eq(announcements.isPublic, true),
    or(isNull(announcements.expiresAt), gt(announcements.expiresAt, new Date()))!,
    or(isNull(announcements.publishAt), sql`${announcements.publishAt} <= ${new Date()}`)!,
    sql`COALESCE(jsonb_array_length(${announcements.audience}->'gender'), 0) = 0`,
    sql`COALESCE(jsonb_array_length(${announcements.audience}->'subgroups'), 0) = 0`,
    sql`COALESCE(jsonb_array_length(${announcements.audience}->'levels'), 0) = 0`,
  );
}

export async function listAnnouncements(page: number, limit: number) {
  const offset = (page - 1) * limit;
  const where = publicAnnouncementWhere();
  const [rows, totals] = await Promise.all([
    db.select(publicAnnouncementFields).from(announcements).leftJoin(mediaAssets, eq(announcements.imageAssetId, mediaAssets.id))
      .where(where).orderBy(desc(announcements.publishedAt)).limit(limit).offset(offset),
    db.select({ count: count() }).from(announcements).where(where),
  ]);
  return { data: rows, total: Number(totals[0]?.count ?? 0) };
}

export async function findAnnouncement(id: string) {
  const [row] = await db.select(publicAnnouncementFields).from(announcements).leftJoin(mediaAssets, eq(announcements.imageAssetId, mediaAssets.id))
    .where(and(eq(announcements.id, id), publicAnnouncementWhere()))
    .limit(1);
  return row ?? null;
}
