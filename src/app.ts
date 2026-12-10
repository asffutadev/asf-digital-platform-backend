import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env.config.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { academicSessionRouter } from "./modules/academic-session/academicSession.routes.js";
import { membersRouter } from "./modules/members/members.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { bibleRouter } from "./modules/bible/bible.routes.js";
import { bibleStudyRouter } from "./modules/bible-study/bibleStudy.routes.js";
import { holyEucharistRouter } from "./modules/holy-eucharist/holyEucharist.routes.js";
import { mediaRouter } from "./modules/media/media.routes.js";
import { fsAdmissionsRouter } from "./modules/fs/fsAdmissions.routes.js";
import { fsTeachersRouter } from "./modules/fs/fsTeachers.routes.js";
import { fsClassesRouter } from "./modules/fs/fsClasses.routes.js";
import { fsManualRouter } from "./modules/fs/fsManual.routes.js";
import { fsSessionsRouter } from "./modules/fs/fsSessions.routes.js";
import { fsStudentsRouter } from "./modules/fs/fsStudents.routes.js";
import { eventsRouter } from "./modules/events/events.routes.js";
import { announcementsRouter } from "./modules/announcements/announcements.routes.js";
import { systemRouter } from "./modules/system/system.routes.js";
import { cmsRouter } from "./modules/cms/cms.routes.js";
import { publicRouter } from "./modules/public/public.routes.js";
import { departmentsRouter } from "./modules/departments/departments.routes.js";
import { presidentRouter } from "./modules/president/president.routes.js";
import { governanceRouter } from "./modules/governance/governance.routes.js";
import { handoverRouter } from "./modules/handover/handover.routes.js";
import { publicityRouter } from "./modules/publicity/publicity.routes.js";
import { pushSubscriptionsRouter } from "./modules/reminders/pushSubscriptions.routes.js";
import { globalRateLimiter } from "./middleware/globalRateLimiter.js";
import { requireTrustedOrigin } from "./middleware/requireTrustedOrigin.js";
import { pool } from "./db/index.js";


export const app = express();

app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(helmet({
  hsts: env.NODE_ENV === "production",
}));

app.use(
  cors({
    origin(origin, callback) {
      const allowedOrigins = new Set(
        env.NODE_ENV === "production"
          ? [new URL(env.FRONTEND_URL).origin]
          : [
              new URL(env.FRONTEND_URL).origin,
              "http://localhost:3000",
              "http://localhost:5173",
              "http://localhost:4173",
              "http://127.0.0.1:4173",
              "http://127.0.0.1:3000",
            ]
      );
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  })
);

app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(globalRateLimiter);
app.use(requireTrustedOrigin);


app.use("/api/auth", authRouter);
app.use("/api/academic-sessions", academicSessionRouter);
app.use("/api/members", membersRouter);
app.use("/api/users", usersRouter);
app.use("/api/bible", bibleRouter);
app.use("/api/bible-study", bibleStudyRouter);
app.use("/api/holy-eucharist", holyEucharistRouter);
app.use("/api/media", mediaRouter);
app.use("/api/fs/admissions", fsAdmissionsRouter);
app.use("/api/fs/classes", fsClassesRouter);
app.use("/api/fs/manual", fsManualRouter);
app.use("/api/fs/students", fsStudentsRouter);
app.use("/api/fs/academic-sessions", fsSessionsRouter);
app.use("/api/fs/teachers", fsTeachersRouter);
app.use("/api/events", eventsRouter);
app.use("/api/announcements", announcementsRouter);
app.use("/api/system", systemRouter);
app.use("/api/content", cmsRouter);
app.use("/api/public", publicRouter);
app.use("/api/departments", departmentsRouter);
app.use("/api/president", presidentRouter);
app.use("/api", governanceRouter);
app.use("/api", handoverRouter);
app.use("/api/publicity", publicityRouter);
app.use("/api/push-subscriptions", pushSubscriptionsRouter);



//should be the last app.use
app.use(errorHandler);

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", environment: env.NODE_ENV });
});

app.get("/ready", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "not_ready" });
  }
});