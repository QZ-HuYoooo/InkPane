export type BlockType = 'heading' | 'text' | 'equation' | 'figure' | 'table';

export interface Block {
  block_id: string;
  type: BlockType;
  page: number;
  bbox: [number, number, number, number];
  raw_text: string;
  image_path: string | null;
}

export interface GlossaryItem {
  term: string;
  full_name: string;
  definition: string;
  first_page: number;
  first_block_id: string;
}

export interface PaperSummary {
  id: string;
  title: string;
  filename: string;
  status: string;
  page_count: number;
  created_at: string;
}

export interface PaperContent {
  paper_id: string;
  title: string;
  page_count: number;
  blocks: Block[];
  glossary: GlossaryItem[];
  translations: Record<string, string>;
}
