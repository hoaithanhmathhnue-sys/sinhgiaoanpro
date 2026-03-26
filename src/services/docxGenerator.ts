import { 
  Document, 
  Packer, 
  Paragraph, 
  TextRun, 
  AlignmentType, 
  Table, 
  TableRow, 
  TableCell, 
  WidthType, 
  BorderStyle,
  HeadingLevel,
  ITableCellBorders,
} from 'docx';
import { saveAs } from 'file-saver';

const FONT = 'Times New Roman';
const BODY_SIZE = 26; // 13pt in half-points
const H1_SIZE = 28;   // 14pt
const H2_SIZE = 26;   // 13pt bold
const H3_SIZE = 26;   // 13pt bold
const H4_SIZE = 26;   // 13pt bold italic

const TABLE_BORDERS: ITableCellBorders = {
  top: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
  bottom: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
  left: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
  right: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
};

/**
 * Parse inline markdown formatting: **bold**, *italic*, ***bold+italic***
 */
function parseInlineFormatting(text: string, baseSize: number = BODY_SIZE): TextRun[] {
  const runs: TextRun[] = [];
  // Match ***bold+italic***, **bold**, *italic*, and plain text
  const regex = /(\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*(.+?)\*|([^*]+))/g;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match[2]) {
      // ***bold+italic***
      runs.push(new TextRun({ text: match[2], bold: true, italics: true, font: FONT, size: baseSize }));
    } else if (match[3]) {
      // **bold**
      runs.push(new TextRun({ text: match[3], bold: true, font: FONT, size: baseSize }));
    } else if (match[4]) {
      // *italic*
      runs.push(new TextRun({ text: match[4], italics: true, font: FONT, size: baseSize }));
    } else if (match[5]) {
      // plain text
      runs.push(new TextRun({ text: match[5], font: FONT, size: baseSize }));
    }
  }

  if (runs.length === 0) {
    runs.push(new TextRun({ text, font: FONT, size: baseSize }));
  }

  return runs;
}

/**
 * Parse a markdown table string into a docx Table
 */
function parseMarkdownTable(tableLines: string[]): Table {
  const rows: string[][] = [];
  
  for (const line of tableLines) {
    const trimmed = line.trim();
    // Skip separator lines (|---|---|)
    if (/^\|[\s\-:|]+\|$/.test(trimmed)) continue;
    
    const cells = trimmed
      .split('|')
      .filter((_, i, arr) => i > 0 && i < arr.length - 1) // Remove first and last empty strings
      .map(cell => cell.trim());
    
    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) {
    return new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('')], borders: TABLE_BORDERS })] })], width: { size: 100, type: WidthType.PERCENTAGE } });
  }

  const colCount = Math.max(...rows.map(r => r.length));

  const tableRows = rows.map((row, rowIndex) => {
    const cells = [];
    for (let i = 0; i < colCount; i++) {
      const cellText = row[i] || '';
      cells.push(new TableCell({
        children: [new Paragraph({
          children: parseInlineFormatting(cellText, BODY_SIZE),
          spacing: { before: 40, after: 40 },
        })],
        borders: TABLE_BORDERS,
        width: { size: Math.floor(100 / colCount), type: WidthType.PERCENTAGE },
      }));
    }
    return new TableRow({ children: cells });
  });

  return new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
  });
}

/**
 * Build a docx Document from markdown-like content
 */
function buildDocument(content: string): Document {
  const lines = content.split('\n');
  const children: (Paragraph | Table)[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Skip empty lines
    if (!trimmed) {
      i++;
      continue;
    }

    // Detect markdown table block
    if (trimmed.startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length >= 2) {
        children.push(parseMarkdownTable(tableLines));
        children.push(new Paragraph({ spacing: { after: 100 } })); // spacing after table
      } else {
        // Not a real table, treat as text
        for (const tl of tableLines) {
          children.push(new Paragraph({
            children: parseInlineFormatting(tl.trim()),
            spacing: { after: 60 },
          }));
        }
      }
      continue;
    }

    // Heading # (H1 - centered, bold, 14pt)
    if (trimmed.startsWith('# ') && !trimmed.startsWith('## ')) {
      children.push(new Paragraph({
        children: parseInlineFormatting(trimmed.replace(/^# /, ''), H1_SIZE).map(run => {
          return new TextRun({ ...run, bold: true, font: FONT, size: H1_SIZE } as any);
        }),
        alignment: AlignmentType.CENTER,
        spacing: { before: 200, after: 200 },
      }));
      i++;
      continue;
    }

    // Heading ## (H2 - bold)
    if (trimmed.startsWith('## ') && !trimmed.startsWith('### ')) {
      children.push(new Paragraph({
        children: [new TextRun({ text: trimmed.replace(/^## /, ''), bold: true, font: FONT, size: H2_SIZE })],
        spacing: { before: 200, after: 100 },
      }));
      i++;
      continue;
    }

    // Heading ### (H3 - bold)
    if (trimmed.startsWith('### ') && !trimmed.startsWith('#### ')) {
      children.push(new Paragraph({
        children: [new TextRun({ text: trimmed.replace(/^### /, ''), bold: true, font: FONT, size: H3_SIZE })],
        spacing: { before: 160, after: 80 },
        indent: { left: 360 },
      }));
      i++;
      continue;
    }

    // Heading #### (H4 - bold italic)
    if (trimmed.startsWith('#### ')) {
      children.push(new Paragraph({
        children: [new TextRun({ text: trimmed.replace(/^#### /, ''), bold: true, italics: true, font: FONT, size: H4_SIZE })],
        spacing: { before: 120, after: 60 },
        indent: { left: 720 },
      }));
      i++;
      continue;
    }

    // Bullet list (- item or * item)
    if (/^[-*]\s/.test(trimmed)) {
      children.push(new Paragraph({
        children: parseInlineFormatting(trimmed.replace(/^[-*]\s/, '')),
        bullet: { level: 0 },
        spacing: { after: 60 },
      }));
      i++;
      continue;
    }

    // Indented bullet (  - item or   * item)
    if (/^\s{2,}[-*]\s/.test(line)) {
      const indent = Math.min(Math.floor((line.length - line.trimStart().length) / 2), 3);
      children.push(new Paragraph({
        children: parseInlineFormatting(trimmed.replace(/^[-*]\s/, '')),
        bullet: { level: indent },
        spacing: { after: 60 },
      }));
      i++;
      continue;
    }

    // Numbered list (1. item, 2. item, etc.)
    if (/^\d+\.\s/.test(trimmed)) {
      children.push(new Paragraph({
        children: parseInlineFormatting(trimmed),
        spacing: { after: 60 },
        indent: { left: 360 },
      }));
      i++;
      continue;
    }

    // Default: regular paragraph with inline formatting
    children.push(new Paragraph({
      children: parseInlineFormatting(trimmed),
      spacing: { after: 80 },
    }));
    i++;
  }

  return new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top: 1134,    // 2cm
            right: 1134,
            bottom: 1134,
            left: 1134,
          }
        }
      },
      children: children
    }]
  });
}

/**
 * Generate and download a single DOCX file
 */
export async function generateDocx(content: string, fileName: string) {
  const doc = buildDocument(content);
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${fileName}.docx`);
}

/**
 * Get DOCX as Blob (for zip packaging)
 */
export async function getDocxBlob(content: string): Promise<Blob> {
  const doc = buildDocument(content);
  return await Packer.toBlob(doc);
}
