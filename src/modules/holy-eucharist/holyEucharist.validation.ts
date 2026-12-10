import { z } from "zod";
import type {
  HolyEucharistAlternativeBranch,
  HolyEucharistContent,
  HolyEucharistNode,
  HolyEucharistPageRange,
  HolyEucharistSeason,
  HolyEucharistSection,
} from "../../types/holyEucharist.js";

const seasonSchema = z.enum(["advent", "lent", "christmas", "easter", "pentecost"]);

const pageRangeSchema: z.ZodType<HolyEucharistPageRange> = z.object({
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
}).refine((range) => range.endPage >= range.startPage);

const nodeBaseSchema = {
  id: z.string().uuid(),
  order: z.number().int().nonnegative(),
  sourcePageRange: pageRangeSchema.nullable(),
  seasonTags: z.array(seasonSchema),
  needsReview: z.boolean(),
  reviewNotes: z.array(z.string().max(500)),
};

const alternativeBranchSchema: z.ZodType<HolyEucharistAlternativeBranch> = z.lazy(() => z.object({
  id: z.string().uuid(),
  label: z.string().trim().min(1).max(255),
  order: z.number().int().nonnegative(),
  enabled: z.boolean(),
  primary: z.boolean(),
  nodes: z.array(contentNodeSchema).max(5000),
}).strict());

export const contentNodeSchema: z.ZodType<HolyEucharistNode> = z.lazy(() => z.discriminatedUnion("type", [
  z.object({ ...nodeBaseSchema, type: z.literal("heading"), text: z.string().min(1).max(10000) }).strict(),
  z.object({ ...nodeBaseSchema, type: z.literal("text"), text: z.string().min(1).max(50000) }).strict(),
  z.object({
    ...nodeBaseSchema,
    type: z.literal("speaker_line"),
    speaker: z.string().trim().min(1).max(80),
    text: z.string().min(1).max(50000),
  }).strict(),
  z.object({ ...nodeBaseSchema, type: z.literal("rubric"), text: z.string().min(1).max(50000) }).strict(),
  z.object({ ...nodeBaseSchema, type: z.literal("alternative_marker"), text: z.string().min(1).max(1000) }).strict(),
  z.object({
    ...nodeBaseSchema,
    type: z.literal("alternative_group"),
    label: z.string().trim().min(1).max(255),
    branches: z.array(alternativeBranchSchema).min(2).max(50),
  }).strict(),
]));

const sectionSchema: z.ZodType<HolyEucharistSection> = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(255),
  kind: z.enum(["main_order", "seasonal", "other"]),
  order: z.number().int().nonnegative(),
  sourcePageRange: pageRangeSchema.nullable(),
  seasonTags: z.array(seasonSchema),
  nodes: z.array(contentNodeSchema).max(5000),
}).strict();

export const holyEucharistContentSchema: z.ZodType<HolyEucharistContent> = z.object({
  schemaVersion: z.literal(1),
  sections: z.array(sectionSchema).min(1).max(200),
}).strict();

export const holyEucharistListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const activationUpdateSchema = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(true) }).strict(),
  z.object({ enabled: z.literal(false) }).strict(),
]);

export type ActivationUpdate = z.infer<typeof activationUpdateSchema>;

export function collectHolyEucharistReviewIssues(content: HolyEucharistContent): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  const trackId = (id: string, path: string) => {
    if (ids.has(id)) issues.push(`${path}: duplicate content ID`);
    ids.add(id);
  };
  const checkNodes = (nodes: HolyEucharistNode[], path: string) => {
    const orders = new Set<number>();
    nodes.forEach((node, index) => {
      const nodePath = `${path}[${index}]`;
      trackId(node.id, nodePath);
      if (orders.has(node.order)) issues.push(`${nodePath}: duplicate order ${node.order}`);
      orders.add(node.order);
      if (node.needsReview) issues.push(`${nodePath}: unresolved review flag`);
      if (node.type === "alternative_marker") {
        issues.push(`${nodePath}: ungrouped alternative marker`);
      }
      if (node.type === "alternative_group") {
        const branchOrders = new Set<number>();
        let enabledPrimaryCount = 0;
        node.branches.forEach((branch, branchIndex) => {
          trackId(branch.id, `${nodePath}.branches[${branchIndex}]`);
          if (branchOrders.has(branch.order)) {
            issues.push(`${nodePath}.branches[${branchIndex}]: duplicate order ${branch.order}`);
          }
          branchOrders.add(branch.order);
          if (branch.primary && branch.enabled) enabledPrimaryCount += 1;
          if (branch.primary && !branch.enabled) {
            issues.push(`${nodePath}.branches[${branchIndex}]: a disabled branch cannot be primary`);
          }
          if (branch.nodes.length === 0) {
            issues.push(`${nodePath}.branches[${branchIndex}]: an alternative branch cannot be empty`);
          }
          checkNodes(branch.nodes, `${nodePath}.branches[${branchIndex}].nodes`);
        });
        if (enabledPrimaryCount !== 1) {
          issues.push(`${nodePath}: exactly one enabled primary branch is required`);
        }
      }
    });
  };

  const sectionOrders = new Set<number>();
  content.sections.forEach((section, index) => {
    trackId(section.id, `sections[${index}]`);
    if (sectionOrders.has(section.order)) issues.push(`sections[${index}]: duplicate order ${section.order}`);
    sectionOrders.add(section.order);
    checkNodes(section.nodes, `sections[${index}].nodes`);
  });
  return issues;
}

export function isHolyEucharistAvailable(input: {
  enabledAt: Date | null;
  expiresAt: Date | null;
  disabledAt: Date | null;
}, now: Date): boolean {
  return input.enabledAt !== null
    && input.expiresAt !== null
    && input.disabledAt === null
    && input.expiresAt.getTime() > now.getTime();
}

export function inferHolyEucharistSeason(label: string): HolyEucharistSeason[] {
  const normalized = label.toLowerCase();
  const seasons: HolyEucharistSeason[] = [];
  if (normalized.includes("advent")) seasons.push("advent");
  if (normalized.includes("lent")) seasons.push("lent");
  if (normalized.includes("christmas")) seasons.push("christmas");
  if (normalized.includes("easter")) seasons.push("easter");
  if (normalized.includes("pentecost")) seasons.push("pentecost");
  return seasons;
}
