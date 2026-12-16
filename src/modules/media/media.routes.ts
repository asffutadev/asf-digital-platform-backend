import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { requireOffice } from "../../middleware/requireOffice.js";
import {
  assignAsset,
  clearPlacementAssignment,
  getPlacement,
  handleUpload,
  getAsset,
  listAssets,
  listPlacements,
  removeAsset,
  updateAsset,
  uploadAsset,
} from "./media.controller.js";

export const mediaRouter = Router();

mediaRouter.get("/placements", listPlacements);
mediaRouter.get("/placements/:key", getPlacement);

mediaRouter.use(requireAuth, requireOffice("publicity-coordinator"));
mediaRouter.get("/assets", listAssets);
mediaRouter.post("/assets", handleUpload, uploadAsset);
mediaRouter.get("/assets/:id", getAsset);
mediaRouter.patch("/assets/:id", updateAsset);
mediaRouter.delete("/assets/:id", removeAsset);
mediaRouter.delete("/placements/:key", clearPlacementAssignment);
mediaRouter.put("/placements/:key", assignAsset);