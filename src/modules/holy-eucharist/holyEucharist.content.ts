import type {
  HolyEucharistAlternativeGroupNode,
  HolyEucharistContent,
  HolyEucharistNode,
} from "../../types/holyEucharist.js";

function orderNodes(nodes: HolyEucharistNode[]): HolyEucharistNode[] {
  return [...nodes]
    .sort((left, right) => left.order - right.order)
    .map((node) => {
      if (node.type !== "alternative_group") return node;
      const branches = node.branches
        .filter((branch) => branch.enabled)
        .sort((left, right) => Number(right.primary) - Number(left.primary) || left.order - right.order)
        .map((branch) => ({ ...branch, nodes: orderNodes(branch.nodes) }));
      return { ...node, branches } satisfies HolyEucharistAlternativeGroupNode;
    });
}

export function createMemberHolyEucharistContent(content: HolyEucharistContent): HolyEucharistContent {
  return {
    ...content,
    sections: [...content.sections]
      .sort((left, right) => left.order - right.order)
      .map((section) => ({ ...section, nodes: orderNodes(section.nodes) })),
  };
}
