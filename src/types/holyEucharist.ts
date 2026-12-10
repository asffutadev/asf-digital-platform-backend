export type HolyEucharistVersionStatus = "draft" | "approved" | "published" | "archived";
export type HolyEucharistSeason = "advent" | "lent" | "christmas" | "easter" | "pentecost";

export interface HolyEucharistPageRange {
  startPage: number;
  endPage: number;
}

interface HolyEucharistNodeBase {
  id: string;
  order: number;
  sourcePageRange: HolyEucharistPageRange | null;
  seasonTags: HolyEucharistSeason[];
  needsReview: boolean;
  reviewNotes: string[];
}

export interface HolyEucharistHeadingNode extends HolyEucharistNodeBase {
  type: "heading";
  text: string;
}

export interface HolyEucharistTextNode extends HolyEucharistNodeBase {
  type: "text";
  text: string;
}

export interface HolyEucharistSpeakerNode extends HolyEucharistNodeBase {
  type: "speaker_line";
  speaker: string;
  text: string;
}

export interface HolyEucharistRubricNode extends HolyEucharistNodeBase {
  type: "rubric";
  text: string;
}

export interface HolyEucharistAlternativeMarkerNode extends HolyEucharistNodeBase {
  type: "alternative_marker";
  text: string;
}

export interface HolyEucharistAlternativeBranch {
  id: string;
  label: string;
  order: number;
  enabled: boolean;
  primary: boolean;
  nodes: HolyEucharistNode[];
}

export interface HolyEucharistAlternativeGroupNode extends HolyEucharistNodeBase {
  type: "alternative_group";
  label: string;
  branches: HolyEucharistAlternativeBranch[];
}

export type HolyEucharistNode =
  | HolyEucharistHeadingNode
  | HolyEucharistTextNode
  | HolyEucharistSpeakerNode
  | HolyEucharistRubricNode
  | HolyEucharistAlternativeMarkerNode
  | HolyEucharistAlternativeGroupNode;

export interface HolyEucharistSection {
  id: string;
  title: string;
  kind: "main_order" | "seasonal" | "other";
  order: number;
  sourcePageRange: HolyEucharistPageRange | null;
  seasonTags: HolyEucharistSeason[];
  nodes: HolyEucharistNode[];
}

export interface HolyEucharistContent {
  schemaVersion: 1;
  sections: HolyEucharistSection[];
}

export interface HolyEucharistOriginalPdf {
  id: string;
  filename: string | null;
  mimeType: string;
  bytes: number;
  resourceType: string;
  format: string;
}

export interface HolyEucharistVersionSummary {
  id: string;
  document: { id: string; slug: string; title: string };
  version: number;
  status: HolyEucharistVersionStatus;
  pageCount: number;
  sha256: string;
  originalPdf: HolyEucharistOriginalPdf;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HolyEucharistVersionDetail extends HolyEucharistVersionSummary {
  originalPdf: HolyEucharistOriginalPdf & {
    provider: string;
    publicId: string;
    url: string;
  };
  content: HolyEucharistContent;
  extractionWarnings: string[];
}

export interface HolyEucharistActivationState {
  available: boolean;
  enabledAt: string | null;
  expiresAt: string | null;
  disabledAt: string | null;
}

export interface PublishedHolyEucharist {
  document: { slug: string; title: string };
  version: { number: number; publishedAt: string | null };
  activation: { enabledAt: string | null; expiresAt: string | null };
  content: HolyEucharistContent;
}
