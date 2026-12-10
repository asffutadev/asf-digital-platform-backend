import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { requireOffice } from "../../middleware/requireOffice.js";
import {
  approveVersion,
  getActivation,
  getAvailability,
  getMemberContent,
  getVersion,
  handlePdfUpload,
  importPdf,
  listVersions,
  publishVersion,
  reviseVersion,
  updateActivation,
  updateVersion,
} from "./holyEucharist.controller.js";

export const holyEucharistRouter = Router();

const coordinatorAccess = [requireAuth, requireOffice("publicity-coordinator")];

holyEucharistRouter.get("/availability", requireAuth, getAvailability);
holyEucharistRouter.get("/", requireAuth, getMemberContent);

holyEucharistRouter.get("/admin/activation", ...coordinatorAccess, getActivation);
holyEucharistRouter.put("/admin/activation", ...coordinatorAccess, updateActivation);
holyEucharistRouter.post("/admin/versions", ...coordinatorAccess, handlePdfUpload, importPdf);
holyEucharistRouter.get("/admin/versions", ...coordinatorAccess, listVersions);
holyEucharistRouter.get("/admin/versions/:id", ...coordinatorAccess, getVersion);
holyEucharistRouter.post("/admin/versions/:id/revise", ...coordinatorAccess, reviseVersion);
holyEucharistRouter.put("/admin/versions/:id", ...coordinatorAccess, updateVersion);
holyEucharistRouter.post("/admin/versions/:id/approve", ...coordinatorAccess, approveVersion);
holyEucharistRouter.post("/admin/versions/:id/publish", ...coordinatorAccess, publishVersion);
