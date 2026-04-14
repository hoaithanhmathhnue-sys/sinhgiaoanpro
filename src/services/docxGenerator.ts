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
  Header,
  TableLayoutType,
  Math as DocxMath,
  MathRun,
} from 'docx';
import { saveAs } from 'file-saver';
import { createMathFromLatex } from './latexMathParser';

const FONT = 'Times New Roman';
const BODY_SIZE = 26; // 13pt in half-points
const H1_SIZE = 28;   // 14pt
const H2_SIZE = 26;   // 13pt bold
const H3_SIZE = 26;   // 13pt bold
const H4_SIZE = 26;   // 13pt bold italic

/** Math rendering mode: 'omml' = Word equation objects, 'latex' = raw LaTeX text */
export type MathMode = 'omml' | 'latex';
let currentMathMode: MathMode = 'omml';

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
 * Pre-process: normalize various LaTeX delimiters to standard $...$ and $$...$$
 */
function normalizeMathDelimiters(text: string): string {
  return text
    // \(...\) → $...$  (inline)
    .replace(/\\\\\((.+?)\\\\\)/g, (_, m) => `$${m}$`)
    .replace(/\\\((.+?)\\\)/g, (_, m) => `$${m}$`)
    // \[...\] → $$...$$ (display) 
    .replace(/\\\\\[(.+?)\\\\\]/g, (_, m) => `$$${m}$$`)
    .replace(/\\\[(.+?)\\\]/g, (_, m) => `$$${m}$$`);
}

/**
 * Parse inline formatting WITH LaTeX math support.
 * Uses manual scanning instead of regex to correctly handle $...$ with nested LaTeX.
 * Returns mixed array of TextRun and DocxMath (both are valid ParagraphChild).
 */
function parseInlineFormattingWithMath(text: string, baseSize: number = BODY_SIZE): (TextRun | InstanceType<typeof DocxMath>)[] {
  const normalized = normalizeMathDelimiters(text);
  const result: (TextRun | InstanceType<typeof DocxMath>)[] = [];
  let buffer = '';
  let i = 0;

  while (i < normalized.length) {
    // Skip $$ (display math handled elsewhere at block level)
    if (normalized[i] === '$' && normalized[i + 1] === '$') {
      buffer += '$$';
      i += 2;
      continue;
    }

    // Detect inline math start $
    if (normalized[i] === '$') {
      // Flush text buffer
      if (buffer) {
        result.push(...parseInlineFormatting(buffer, baseSize));
        buffer = '';
      }

      // Scan for closing $
      let j = i + 1;
      let mathContent = '';
      let found = false;
      while (j < normalized.length) {
        if (normalized[j] === '$' && normalized[j - 1] !== '\\') {
          mathContent = normalized.substring(i + 1, j);
          found = true;
          j++; // skip closing $
          break;
        }
        j++;
      }

      if (found && mathContent.trim()) {
        if (currentMathMode === 'omml') {
          try {
            result.push(createMathFromLatex(mathContent));
          } catch {
            result.push(new TextRun({ text: mathContent, font: FONT, size: baseSize, italics: true }));
          }
        } else {
          // LaTeX mode: keep as styled text
          result.push(new TextRun({ text: `$${mathContent}$`, font: 'Cambria Math', size: baseSize, italics: true }));
        }
        i = j;
      } else {
        // No closing $ found, treat as literal
        buffer += '$';
        i++;
      }
      continue;
    }

    buffer += normalized[i];
    i++;
  }

  // Flush remaining buffer
  if (buffer) {
    result.push(...parseInlineFormatting(buffer, baseSize));
  }

  if (result.length === 0) {
    result.push(new TextRun({ text, font: FONT, size: baseSize }));
  }

  return result;
}

/**
 * Strip HTML tags from AI output — converts common HTML to markdown equivalents
 */
function stripHtml(content: string): string {
  return content
    // Convert HTML bold to markdown bold
    .replace(/<b>([^<]*)<\/b>/gi, '**$1**')
    .replace(/<strong>([^<]*)<\/strong>/gi, '**$1**')
    // Convert HTML italic to markdown italic
    .replace(/<i>([^<]*)<\/i>/gi, '*$1*')
    .replace(/<em>([^<]*)<\/em>/gi, '*$1*')
    // Convert <br> / <br/> to newline
    .replace(/<br\s*\/?>/gi, '\n')
    // Strip remaining HTML tags (font, p, div, span, etc.)
    .replace(/<[^>]+>/g, '')  
    // Clean up HTML entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    // Clean up excessive whitespace
    .replace(/\n{3,}/g, '\n\n');
}

/**
 * Parse a markdown table string into a docx Table
 * Fixed: wider columns, proper layout for landscape-style content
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

  // Smart column sizing: if 2 columns, use 35%/65% (label/content)
  // Otherwise distribute evenly
  const getColWidth = (colIndex: number): number => {
    if (colCount === 2) {
      return colIndex === 0 ? 35 : 65;
    }
    if (colCount === 3) {
      return colIndex === 0 ? 10 : colIndex === 1 ? 45 : 45;
    }
    return Math.floor(100 / colCount);
  };

  const tableRows = rows.map((row, rowIndex) => {
    const cells = [];
    for (let i = 0; i < colCount; i++) {
      const cellText = row[i] || '';
      const isHeaderRow = rowIndex === 0;
      const cellChildren = parseInlineFormattingWithMath(cellText, BODY_SIZE).map(child => {
        if (isHeaderRow && child instanceof TextRun) {
          return new TextRun({ ...(child as any).root?.[1] || {}, text: (child as any).root?.[1]?.text || cellText, bold: true, font: FONT, size: BODY_SIZE });
        }
        return child;
      });
      cells.push(new TableCell({
        children: [new Paragraph({
          children: cellChildren,
          spacing: { before: 60, after: 60 },
        })],
        borders: TABLE_BORDERS,
        width: { size: getColWidth(i), type: WidthType.PERCENTAGE },
      }));
    }
    return new TableRow({ children: cells });
  });

  return new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
  });
}

/**
 * Build a docx Document from markdown-like content
 * Fixed: proper bullet handling, header formatting, table widths
 */
function buildDocument(content: string): Document {
  const cleanedContent = normalizeMathDelimiters(stripHtml(content));
  const lines = cleanedContent.split('\n');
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

    // Detect display math block: $$...$$
    if (trimmed.startsWith('$$')) {
      let mathContent = trimmed.slice(2);
      // Single-line display math: $$formula$$
      if (mathContent.endsWith('$$') && mathContent.length > 2) {
        mathContent = mathContent.slice(0, -2);
      } else {
        // Multi-line display math — collect until closing $$
        mathContent = mathContent.endsWith('$$') ? mathContent.slice(0, -2) : mathContent;
        i++;
        while (i < lines.length) {
          const nextLine = lines[i].trim();
          if (nextLine.endsWith('$$')) {
            mathContent += ' ' + nextLine.slice(0, -2);
            break;
          }
          mathContent += ' ' + nextLine;
          i++;
        }
      }
      if (currentMathMode === 'omml') {
        try {
          children.push(new Paragraph({
            children: [createMathFromLatex(mathContent.trim())],
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 120 },
          }));
        } catch {
          children.push(new Paragraph({
            children: [new TextRun({ text: `$$${mathContent}$$`, font: FONT, size: BODY_SIZE })],
            spacing: { after: 80 },
          }));
        }
      } else {
        // LaTeX mode: keep as styled text
        children.push(new Paragraph({
          children: [new TextRun({ text: `$$${mathContent.trim()}$$`, font: 'Cambria Math', size: BODY_SIZE, italics: true })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 120 },
        }));
      }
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
            children: parseInlineFormattingWithMath(tl.trim()),
            spacing: { after: 60 },
          }));
        }
      }
      continue;
    }

    // Heading # (H1 - centered, bold, 14pt)
    if (trimmed.startsWith('# ') && !trimmed.startsWith('## ')) {
      children.push(new Paragraph({
        children: parseInlineFormattingWithMath(trimmed.replace(/^# /, ''), H1_SIZE).map(child =>
          child instanceof TextRun ? new TextRun({ ...(child as any).root?.[1] || {}, text: (child as any).root?.[1]?.text || trimmed.replace(/^# /, ''), bold: true, font: FONT, size: H1_SIZE }) : child
        ),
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

    // Bullet list (- item or * item) — use plain text "- " prefix (no Word bullet)
    if (/^[-*]\s/.test(trimmed)) {
      const bulletText = trimmed.replace(/^[-*]\s+/, '');
      children.push(new Paragraph({
        children: [
          new TextRun({ text: '- ', font: FONT, size: BODY_SIZE }),
          ...parseInlineFormattingWithMath(bulletText),
        ],
        spacing: { after: 60 },
        indent: { left: 360 },
      }));
      i++;
      continue;
    }

    // Indented bullet (  - item or   * item) — use "+" prefix for sub-items
    if (/^\s{2,}[-*]\s/.test(line)) {
      const bulletText = trimmed.replace(/^[-*]\s+/, '');
      children.push(new Paragraph({
        children: [
          new TextRun({ text: '+ ', font: FONT, size: BODY_SIZE }),
          ...parseInlineFormattingWithMath(bulletText),
        ],
        spacing: { after: 60 },
        indent: { left: 720 },
      }));
      i++;
      continue;
    }

    // Numbered list (1. item, 2. item, etc.) — keep the number prefix in text
    if (/^\d+\.\s/.test(trimmed)) {
      children.push(new Paragraph({
        children: parseInlineFormattingWithMath(trimmed),
        spacing: { after: 60 },
        indent: { left: 360 },
      }));
      i++;
      continue;
    }

    // Default: regular paragraph with inline formatting
    children.push(new Paragraph({
      children: parseInlineFormattingWithMath(trimmed),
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
            left: 1701,   // 3cm left margin for binding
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
export async function generateDocx(content: string, fileName: string, mathMode: MathMode = 'omml') {
  currentMathMode = mathMode;
  const doc = buildDocument(content);
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${fileName}.docx`);
}

/**
 * Get DOCX as Blob (for zip packaging)
 */
export async function getDocxBlob(content: string, mathMode: MathMode = 'omml'): Promise<Blob> {
  currentMathMode = mathMode;
  const doc = buildDocument(content);
  return await Packer.toBlob(doc);
}
