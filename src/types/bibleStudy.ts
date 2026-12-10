export interface NestedStudyGuideItem {
  marker: string | null;
  text: string;
  level: number;
  children: NestedStudyGuideItem[];
}

export interface PageProvenance {
  startPage: number;
  endPage: number;
}
