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
  ITableCellBorders,
  TableLayoutType,
  VerticalAlign,
  ShadingType,
  Math as DocxMath,
  PageOrientation,
  Footer,
  PageNumber,
  LevelFormat,
} from 'docx';
import fileSaver from 'file-saver';
import { createMathFromLatex } from './latexMathParser';

// file-saver is CommonJS. Using its named export works after Vite transforms it
// but breaks direct Node-based QA; normalize both shapes here.
const saveAs: typeof fileSaver = (fileSaver as any).saveAs || fileSaver;

const FONT = 'Times New Roman';
const CODE_FONT = 'Consolas';
const TEXT_COLOR = '000000';

// Kích thước nửa-point (half-points) chuẩn giáo án Việt Nam
const TITLE_SIZE = 28; // 14pt (Tiêu đề bài dạy / Heading 1)
const BODY_SIZE = 26;  // 13pt (Nội dung & mục I, II, III, Hoạt động)
const TABLE_SIZE = 24; // 12pt (Nội dung trong bảng cho gọn đẹp, không tràn dòng)
const CODE_SIZE = 22;  // 11pt (Khối mã nguồn nếu có)

// Khổ giấy A4 chuẩn Việt Nam (210mm x 297mm) theo Nghị định 30/2020/NĐ-CP
const A4_WIDTH_DXA = 11906;
const A4_HEIGHT_DXA = 16838;
const MARGIN_TOP_DXA = 1134;    // 2.0 cm
const MARGIN_BOTTOM_DXA = 1134; // 2.0 cm
const MARGIN_LEFT_DXA = 1701;   // 3.0 cm (chừa lề đóng gáy)
const MARGIN_RIGHT_DXA = 1134;  // 2.0 cm
const TABLE_WIDTH_DXA = A4_WIDTH_DXA - MARGIN_LEFT_DXA - MARGIN_RIGHT_DXA; // 9071 dxa

const LINE_BREAK_TOKEN = '\uE002';

/** Math rendering mode: 'omml' = Word equation objects, 'latex' = raw LaTeX text */
export type MathMode = 'omml' | 'latex';

const TABLE_BORDERS: ITableCellBorders = {
  top: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
  left: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
  right: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
};

const NO_BORDERS: ITableCellBorders = {
  top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
};

const KNOWN_HTML_TAG_REGEX =
  /<\/?(?:p|div|span|font|table|thead|tbody|tfoot|tr|td|th|ul|ol|li|h[1-6]|section|article|header|footer|main|aside|hr|img|a|sup|sub|small|big|center|blockquote|pre|code|mark|del|ins|s|u|b|i|strong|em|br)(?:\s+[^<>]*?)?\/?>/gi;

/**
 * Chuẩn hóa delimiter LaTeX \(...\) -> $...$ và \[...\] -> $$...$$ (hỗ trợ cả công thức nhiều dòng).
 */
function normalizeMathDelimiters(text: string): string {
  return text
    .replace(/\\\\\(([\s\S]+?)\\\\\)/g, (_, m) => `$${m}$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => `$${m}$`)
    .replace(/\\\\\[([\s\S]+?)\\\\\]/g, (_, m) => `$$${m}$$`)
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => `$$${m}$$`);
}

/**
 * Làm sạch HTML an toàn:
 * - Bảo vệ <br> bên trong các dòng bảng Markdown thành LINE_BREAK_TOKEN để không chặt đôi hàng bảng.
 * - Chỉ xóa các thẻ HTML thực thụ theo danh sách chuẩn, TUYỆT ĐỐI KHÔNG xóa bất đẳng thức Toán (0 < x < 5, a < b và c > d).
 */
function sanitizeContent(rawContent: string): string {
  let content = (rawContent || '').replace(/\r\n?/g, '\n').trim();

  // Bóc code fence bọc toàn bộ giáo án nếu AI lỡ bọc ```markdown ... ```
  const wrappedMatch = content.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```\s*$/i);
  if (wrappedMatch) {
    content = wrappedMatch[1].trim();
  }

  // Bảo vệ <br> trong các dòng bảng Markdown trước khi convert <br> ngoài bảng thành \n
  content = content
    .split('\n')
    .map((line) => {
      if (line.trim().startsWith('|')) {
        return line.replace(/<br\s*\/?>/gi, LINE_BREAK_TOKEN);
      }
      return line;
    })
    .join('\n');

  content = content
    // Convert HTML bold / italic phổ biến sang Markdown
    .replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, '**$1**')
    .replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, '*$1*')
    // Convert <br> ngoài bảng thành xuống dòng
    .replace(/<br\s*\/?>/gi, '\n')
    // Đóng thẻ đoạn/div/li thành xuống dòng
    .replace(/<\/(?:p|div|li|tr)>/gi, '\n')
    // Chỉ gỡ thẻ HTML đã biết (không bao giờ ăn nhầm bất đẳng thức Toán x < 5 ... y > 2)
    .replace(KNOWN_HTML_TAG_REGEX, '')
    // Giải mã HTML entities phổ biến
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&le;/gi, '≤')
    .replace(/&ge;/gi, '≥')
    .replace(/&ne;/gi, '≠')
    .replace(/&times;/gi, '×')
    .replace(/&divide;/gi, '÷')
    .replace(/&plusmn;/gi, '±')
    .replace(/&deg;/gi, '°')
    .replace(/&rarr;/gi, '→')
    .replace(/&larr;/gi, '←')
    .replace(/&harr;/gi, '↔')
    .replace(/&infin;/gi, '∞')
    .replace(/&pi;/gi, 'π')
    .replace(/\n{3,}/g, '\n\n');

  return normalizeMathDelimiters(content);
}

/**
 * Chuẩn hóa khoảng trắng trước dấu câu trong văn bản tiếng Việt thường (không áp cho công thức math).
 */
function polishVietnamesePunctuation(segment: string): string {
  return segment
    .replace(/\\\$/g, '$')
    .replace(/\\([*_#])/g, '$1')
    .replace(/[ \t]+([,.;:!?])(?=\s|$)/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')');
}

/**
 * Tokenize công thức toán ($...$, $$...$$) trước rồi parse Markdown inline (***, **, *, `code`).
 */
function parseInlineFormattingWithMath(
  text: string,
  mathMode: MathMode,
  baseSize: number = BODY_SIZE,
  forceBold: boolean = false,
  forceItalics: boolean = false
): (TextRun | InstanceType<typeof DocxMath>)[] {
  const normalized = normalizeMathDelimiters(text);
  const mathChildren: (TextRun | InstanceType<typeof DocxMath>)[] = [];
  let tokenized = '';
  let cursor = 0;

  while (cursor < normalized.length) {
    if (normalized[cursor] !== '$' || normalized[cursor - 1] === '\\') {
      tokenized += normalized[cursor];
      cursor++;
      continue;
    }

    const delimiter = normalized[cursor + 1] === '$' ? '$$' : '$';
    const start = cursor + delimiter.length;
    let end = start;
    let found = false;

    while (end < normalized.length) {
      if (
        normalized.startsWith(delimiter, end) &&
        normalized[end - 1] !== '\\' &&
        (delimiter === '$$' || normalized[end + 1] !== '$')
      ) {
        found = true;
        break;
      }
      end++;
    }

    if (!found) {
      tokenized += delimiter;
      cursor += delimiter.length;
      continue;
    }

    const mathContent = normalized.slice(start, end).trim();
    if (!mathContent) {
      tokenized += delimiter + delimiter;
      cursor = end + delimiter.length;
      continue;
    }

    let mathChild: TextRun | InstanceType<typeof DocxMath>;
    if (mathMode === 'omml') {
      try {
        mathChild = createMathFromLatex(mathContent);
      } catch {
        mathChild = new TextRun({
          text: mathContent,
          font: 'Cambria Math',
          size: baseSize,
          italics: true,
          color: TEXT_COLOR,
        });
      }
    } else {
      mathChild = new TextRun({
        text: `${delimiter}${mathContent}${delimiter}`,
        font: 'Cambria Math',
        size: baseSize,
        italics: true,
        color: TEXT_COLOR,
      });
    }

    const marker = `\uE000${mathChildren.length}\uE001`;
    mathChildren.push(mathChild);
    tokenized += marker;
    cursor = end + delimiter.length;
  }

  const result: (TextRun | InstanceType<typeof DocxMath>)[] = [];

  const pushStyledSegment = (
    segment: string,
    bold: boolean,
    italics: boolean,
    isCode: boolean = false
  ) => {
    const parts = segment.split(/(\uE000\d+\uE001)/g).filter(Boolean);
    for (const part of parts) {
      const tokenMatch = part.match(/^\uE000(\d+)\uE001$/);
      if (tokenMatch) {
        result.push(mathChildren[Number(tokenMatch[1])]);
      } else {
        const cleanText = isCode ? part : polishVietnamesePunctuation(part);
        if (!cleanText) continue;
        result.push(
          new TextRun({
            text: cleanText,
            bold: bold || forceBold,
            italics: italics || forceItalics,
            font: isCode ? CODE_FONT : FONT,
            size: isCode ? Math.max(CODE_SIZE, baseSize - 2) : baseSize,
            color: TEXT_COLOR,
          })
        );
      }
    }
  };

  // Match `code`, ***bold italic***, **bold**, *italic*, văn bản thường, hoặc dấu * / ` đơn lẻ
  const markdownRegex =
    /(`([^`\n]+)`|\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*([^*\n]+?)\*|([^*`]+)|([*`]))/g;
  let match: RegExpExecArray | null;
  while ((match = markdownRegex.exec(tokenized)) !== null) {
    if (match[2] !== undefined) pushStyledSegment(match[2], false, false, true);
    else if (match[3] !== undefined) pushStyledSegment(match[3], true, true);
    else if (match[4] !== undefined) pushStyledSegment(match[4], true, false);
    else if (match[5] !== undefined) pushStyledSegment(match[5], false, true);
    else pushStyledSegment(match[6] ?? match[7] ?? '', false, false);
  }

  if (result.length === 0) {
    result.push(
      new TextRun({
        text: polishVietnamesePunctuation(text),
        font: FONT,
        size: baseSize,
        bold: forceBold,
        italics: forceItalics,
        color: TEXT_COLOR,
      })
    );
  }

  return result;
}

/**
 * Tách một dòng bảng Markdown thành danh sách các ô.
 * Bảo toàn dấu `|` nằm bên trong công thức toán `$...$` / `$$...$$` (như `|x|` hay `A | B`).
 */
function splitMarkdownTableRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && body[body.length - 2] !== '\\') body = body.slice(0, -1);

  const cells: string[] = [];
  let cell = '';
  let mathDelimiter: '$' | '$$' | null = null;

  for (let index = 0; index < body.length; index++) {
    const char = body[index];

    if (char === '$' && body[index - 1] !== '\\') {
      const delimiter: '$' | '$$' = body[index + 1] === '$' ? '$$' : '$';
      if (mathDelimiter === null) mathDelimiter = delimiter;
      else if (mathDelimiter === delimiter) mathDelimiter = null;
      cell += delimiter;
      if (delimiter === '$$') index++;
      continue;
    }

    if (char === '|' && mathDelimiter === null && body[index - 1] !== '\\') {
      cells.push(cell.trim());
      cell = '';
      continue;
    }

    cell += char;
  }

  cells.push(cell.trim());
  return cells;
}

function isLessonHeaderTable(rows: string[][], isNearTop: boolean): boolean {
  if (!isNearTop || rows.length === 0) return false;
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount !== 2 || rows.length > 5) return false;
  const fullText = rows.flat().join(' ').toLowerCase();
  const hits = [
    /trường\s*:/i.test(fullText),
    /tổ(?:\s+chuyên\s+môn|\s+bộ\s+môn)?\s*:/i.test(fullText),
    /(?:họ\s+và\s+tên\s+)?giáo\s+viên\s*:/i.test(fullText),
    /ngày\s+(?:soạn|dạy|bắt\s+đầu\s+dạy)\s*:/i.test(fullText),
    /(?:thứ\s+tự\s+)?tiết\s*:/i.test(fullText),
  ].filter(Boolean).length;
  return hits >= 2;
}

function computeColumnWidths(rows: string[][], colCount: number, isHeaderTable: boolean): number[] {
  let ratios: number[];
  if (isHeaderTable && colCount === 2) {
    ratios = [48, 52];
  } else if (colCount === 2) {
    const h0 = (rows[0]?.[0] || '').toLowerCase();
    ratios = /hoạt động|bước|tiêu chí|lĩnh vực|nội dung/.test(h0) ? [34, 66] : [42, 58];
  } else if (colCount === 3) {
    const h0 = (rows[0]?.[0] || '').toLowerCase();
    ratios = /stt|tt|số/.test(h0) ? [10, 45, 45] : [22, 39, 39];
  } else if (colCount === 4) {
    const h0 = (rows[0]?.[0] || '').toLowerCase();
    const h3 = (rows[0]?.[3] || '').toLowerCase();
    if (/stt|tt/.test(h0) && /điểm/.test(h3)) {
      ratios = [8, 24, 52, 16];
    } else if (/stt|tt/.test(h0)) {
      ratios = [8, 22, 42, 28];
    } else {
      ratios = [25, 25, 25, 25];
    }
  } else {
    ratios = Array.from({ length: colCount }, () => 100 / colCount);
  }

  const widths = ratios.map((r) => Math.floor((TABLE_WIDTH_DXA * r) / 100));
  const used = widths.reduce((sum, w) => sum + w, 0);
  widths[widths.length - 1] += TABLE_WIDTH_DXA - used;
  return widths;
}

function parseMarkdownTable(
  tableLines: string[],
  mathMode: MathMode,
  isNearTop: boolean
): Table {
  const rows: string[][] = [];

  for (const line of tableLines) {
    const trimmed = line.trim();
    // Bỏ qua dòng phân cách separator của bảng Markdown (|---|---|, |:---|---:|)
    if (/^\|[\s\-:|]+\|$/.test(trimmed) && trimmed.includes('-')) continue;

    const cells = splitMarkdownTableRow(trimmed);
    if (cells.length > 0 && cells.some((c) => c.length > 0 || cells.length > 1)) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) {
    return new Table({
      rows: [
        new TableRow({
          children: [new TableCell({ children: [new Paragraph('')], borders: TABLE_BORDERS })],
        }),
      ],
      width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
    });
  }

  const colCount = Math.max(...rows.map((r) => r.length));
  const headerTable = isLessonHeaderTable(rows, isNearTop);
  const columnWidths = computeColumnWidths(rows, colCount, headerTable);
  const cellFontSize = headerTable ? BODY_SIZE : TABLE_SIZE;

  const tableRows = rows.map((row, rowIndex) => {
    const isHeaderRow = !headerTable && rowIndex === 0;
    const cells: TableCell[] = [];

    for (let i = 0; i < colCount; i++) {
      const rawCell = (row[i] || '').replace(/^\s*-{4,}\s*$/, '').trim();
      const subLines = rawCell
        .split(LINE_BREAK_TOKEN)
        .map((s) => s.trim())
        .filter((s, idx, arr) => s.length > 0 || arr.length === 1);

      const cellParagraphs = subLines.map((subLine) => {
        const isNarrowNumeric =
          !isHeaderRow &&
          !headerTable &&
          ((i === 0 && /^\d{1,3}\.?$/.test(subLine)) ||
            (colCount >= 4 && i === colCount - 1 && /^\*?\*?\d+(?:[.,]\d+)?\*?\*?$/.test(subLine)));

        return new Paragraph({
          children: parseInlineFormattingWithMath(subLine, mathMode, cellFontSize, isHeaderRow),
          alignment: isHeaderRow
            ? AlignmentType.CENTER
            : isNarrowNumeric
              ? AlignmentType.CENTER
              : AlignmentType.LEFT,
          spacing: { line: 276, before: 30, after: 30 },
        });
      });

      cells.push(
        new TableCell({
          children: cellParagraphs.length > 0 ? cellParagraphs : [new Paragraph('')],
          borders: headerTable ? NO_BORDERS : TABLE_BORDERS,
          width: { size: columnWidths[i], type: WidthType.DXA },
          verticalAlign: headerTable ? VerticalAlign.TOP : VerticalAlign.CENTER,
          margins: headerTable
            ? { top: 40, bottom: 40, left: 60, right: 60 }
            : { top: 80, bottom: 80, left: 110, right: 110 },
          ...(isHeaderRow
            ? {
                shading: { type: ShadingType.CLEAR, fill: 'E6F4F1', color: 'auto' },
              }
            : {}),
        })
      );
    }

    return new TableRow({
      children: cells,
      tableHeader: isHeaderRow,
      cantSplit: true,
    });
  });

  return new Table({
    rows: tableRows,
    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.LEFT,
  });
}

/**
 * Định dạng nhãn cấu trúc đầu dòng (a) Mục tiêu:, Bước 1: Chuyển giao nhiệm vụ:...) để in đậm nhãn rõ đẹp.
 */
function buildLabeledParagraph(
  text: string,
  mathMode: MathMode,
  indentLeft: number,
  spacingBefore = 40
): Paragraph {
  const plain = text.replace(/\*\*/g, '').trim();
  const labelMatch = plain.match(
    /^((?:[a-d][.)]\s*(?:Mục tiêu|Nội dung|Sản phẩm|Tổ chức thực hiện)|Bước\s+\d+(?:\s*[:.)-]\s*[^:\n]{1,45})?|Dự kiến tình huống học sinh)\s*:?)(.*)$/i
  );

  if (labelMatch && !text.trim().startsWith('**')) {
    const labelPart = labelMatch[1].trim();
    const restPart = labelMatch[2] || '';
    const runs = [
      ...parseInlineFormattingWithMath(labelPart, mathMode, BODY_SIZE, true, false),
      ...(restPart
        ? parseInlineFormattingWithMath(restPart, mathMode, BODY_SIZE, false, false)
        : []),
    ];
    return new Paragraph({
      children: runs,
      alignment: AlignmentType.JUSTIFIED,
      indent: { left: indentLeft },
      spacing: { line: 288, before: spacingBefore, after: 60 },
      keepNext: restPart.trim().length === 0,
    });
  }

  return new Paragraph({
    children: parseInlineFormattingWithMath(text, mathMode, BODY_SIZE),
    alignment: AlignmentType.JUSTIFIED,
    indent: { left: indentLeft },
    spacing: { line: 288, before: spacingBefore, after: 60 },
    keepNext: plain.endsWith(':'),
  });
}

/**
 * Xây dựng tài liệu Word (.docx) chuẩn A4, Times New Roman 13pt, công thức OMML/LaTeX sạch đẹp.
 */
export function buildDocument(content: string, mathMode: MathMode = 'omml'): Document {
  const cleanedContent = sanitizeContent(content);
  const lines = cleanedContent.split('\n');
  const children: (Paragraph | Table)[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Bỏ dòng trống
    if (!trimmed) {
      i++;
      continue;
    }

    // Bỏ qua đường kẻ ngang Markdown (---, ***, ___) và thanh trang trí ASCII (═══, ━━━, ───)
    if (/^(?:[-*_]{3,}|[═━─=]{3,})$/.test(trimmed.replace(/\s+/g, ''))) {
      i++;
      continue;
    }

    // Khối mã nguồn ``` ... ``` (môn Tin học / Công nghệ)
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) i++;

      if (codeLines.length > 0) {
        children.push(
          new Table({
            rows: [
              new TableRow({
                cantSplit: false,
                children: [
                  new TableCell({
                    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
                    borders: {
                      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                      left: { style: BorderStyle.SINGLE, size: 12, color: '0D9488' },
                      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    },
                    shading: { type: ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' },
                    margins: { top: 100, bottom: 100, left: 160, right: 140 },
                    children: codeLines.map(
                      (cl) =>
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: cl || ' ',
                              font: CODE_FONT,
                              size: CODE_SIZE,
                              color: '1E293B',
                            }),
                          ],
                          spacing: { line: 240, before: 0, after: 0 },
                        })
                    ),
                  }),
                ],
              }),
            ],
            width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
            columnWidths: [TABLE_WIDTH_DXA],
            layout: TableLayoutType.FIXED,
          })
        );
        children.push(new Paragraph({ spacing: { after: 80 } }));
      }
      continue;
    }

    // Công thức hiển thị riêng dòng: $$...$$
    if (trimmed.startsWith('$$')) {
      let mathContent = trimmed.slice(2);
      if (mathContent.endsWith('$$') && mathContent.length >= 2) {
        mathContent = mathContent.slice(0, -2);
      } else {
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
      const formulaStr = mathContent.trim();
      if (formulaStr) {
        if (mathMode === 'omml') {
          try {
            children.push(
              new Paragraph({
                children: [createMathFromLatex(formulaStr)],
                alignment: AlignmentType.CENTER,
                spacing: { before: 100, after: 100 },
              })
            );
          } catch {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: formulaStr,
                    font: 'Cambria Math',
                    size: BODY_SIZE,
                    italics: true,
                    color: TEXT_COLOR,
                  }),
                ],
                alignment: AlignmentType.CENTER,
                spacing: { before: 100, after: 100 },
              })
            );
          }
        } else {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `$$${formulaStr}$$`,
                  font: 'Cambria Math',
                  size: BODY_SIZE,
                  italics: true,
                  color: TEXT_COLOR,
                }),
              ],
              alignment: AlignmentType.CENTER,
              spacing: { before: 100, after: 100 },
            })
          );
        }
      }
      i++;
      continue;
    }

    // Khối bảng Markdown
    if (trimmed.startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length >= 2) {
        const isNearTop = children.length <= 2;
        children.push(parseMarkdownTable(tableLines, mathMode, isNearTop));
        children.push(new Paragraph({ spacing: { before: 0, after: 80 } }));
      } else {
        for (const tl of tableLines) {
          children.push(
            new Paragraph({
              children: parseInlineFormattingWithMath(tl.trim(), mathMode),
              alignment: AlignmentType.JUSTIFIED,
              spacing: { line: 288, after: 60 },
            })
          );
        }
      }
      continue;
    }

    // Tiêu đề Markdown (# đến ######) — tuyệt đối không để rò rỉ dấu # ra Word
    const headingMatch = trimmed.match(/^(#{1,6})\s*(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
      const plainHeading = headingText.replace(/\*+/g, '').trim();
      const isCenteredTitle =
        level === 1 ||
        (children.length <= 10 &&
          /^(?:TÊN BÀI DẠY|KẾ HOẠCH BÀI DẠY|KẾ HOẠCH NGHIÊN CỨU BÀI HỌC|CHƯƠNG\b|BÀI\s+\d|CHỦ ĐỀ\b|MÔN HỌC\/HOẠT ĐỘNG GIÁO DỤC|THỜI GIAN THỰC HIỆN)/i.test(
            plainHeading
          ));
      const headingSize = level === 1 ? TITLE_SIZE : BODY_SIZE;

      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(
            headingText,
            mathMode,
            headingSize,
            true,
            level >= 4 && !isCenteredTitle
          ),
          alignment: isCenteredTitle ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: {
            before: isCenteredTitle ? 100 : level <= 2 ? 180 : 140,
            after: isCenteredTitle ? 60 : 80,
          },
          keepNext: true,
          keepLines: true,
        })
      );
      i++;
      continue;
    }

    // Cụm tiêu đề đầu giáo án khi AI không dùng dấu #
    const plainTrimmed = trimmed.replace(/\*+/g, '').trim();
    if (
      children.length <= 10 &&
      /^(?:TÊN BÀI DẠY|KẾ HOẠCH BÀI DẠY|KẾ HOẠCH NGHIÊN CỨU BÀI HỌC|CHỦ ĐỀ\s*:|CHƯƠNG\s+[IVX\d]+|Môn học\/Hoạt động giáo dục\s*:|Thời gian thực hiện\s*:)/i.test(
        plainTrimmed
      )
    ) {
      const isMainBanner = /^(?:TÊN BÀI DẠY|KẾ HOẠCH BÀI DẠY|KẾ HOẠCH NGHIÊN CỨU BÀI HỌC)/i.test(
        plainTrimmed
      );
      const isSubMeta = /^(?:Môn học\/Hoạt động giáo dục\s*:|Thời gian thực hiện\s*:)/i.test(
        plainTrimmed
      );
      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(
            trimmed,
            mathMode,
            isMainBanner ? TITLE_SIZE : BODY_SIZE,
            !isSubMeta,
            isSubMeta
          ),
          alignment: AlignmentType.CENTER,
          spacing: { before: isMainBanner ? 140 : 40, after: 60 },
          keepNext: true,
          keepLines: true,
        })
      );
      i++;
      continue;
    }

    // Tiêu đề phần lớn không có dấu # (I. MỤC TIÊU, II. THIẾT BỊ..., PHẦN 1:, HƯỚNG DẪN VỀ NHÀ, HOẠT ĐỘNG 1:)
    if (
      /^(?:[IVX]+\.\s+[A-ZÀ-Ỹ]|PHẦN\s+\d+\s*:|HƯỚNG DẪN VỀ NHÀ\b|(?:\d+\.\s*|[A-D]\.\s*)?HOẠT ĐỘNG\s+\d|Hoạt động\s+\d+\.\d+)/.test(
        plainTrimmed
      ) &&
      plainTrimmed.length <= 160
    ) {
      const isMajorPart = /^(?:[IVX]+\.|PHẦN\s+\d+|HƯỚNG DẪN VỀ NHÀ)/i.test(plainTrimmed);
      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(trimmed, mathMode, BODY_SIZE, true, false),
          alignment: AlignmentType.LEFT,
          spacing: {
            before: isMajorPart ? 200 : 140,
            after: 70,
          },
          keepNext: true,
          keepLines: true,
        })
      );
      i++;
      continue;
    }

    // Trích dẫn Markdown (>) — giữ thụt lề nhấn mạnh, bỏ ký tự >
    if (/^>+/.test(trimmed)) {
      const quoteText = trimmed.replace(/^>+\s*/, '').replace(/^[-*+•]\s+/, '');
      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(quoteText, mathMode, BODY_SIZE),
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 288, after: 60 },
          indent: { left: 420 },
        })
      );
      i++;
      continue;
    }

    // Danh sách bullet (-, *, +, •, ▪, –) và nhãn cấu trúc a)-d), Bước 1-4
    const bulletMatch = line.match(/^(\s*)([-*+•▪–])\s+(.*)$/);
    if (bulletMatch) {
      const indentSpaces = bulletMatch[1].replace(/\t/g, '    ').length;
      const markerChar = bulletMatch[2];
      const bulletText = bulletMatch[3].trim();
      const plainBulletText = bulletText.replace(/\*+/g, '').trim();

      const isStructuralLabel =
        /^[a-d][.)]\s*(?:Mục tiêu|Nội dung|Sản phẩm|Tổ chức thực hiện)\b/i.test(plainBulletText) ||
        /^Bước\s+\d+(?:\s*[:.)-]|\b)/i.test(plainBulletText) ||
        /^Dự kiến tình huống học sinh\b/i.test(plainBulletText);

      if (isStructuralLabel) {
        const isStep = /^Bước\s+\d+/i.test(plainBulletText);
        children.push(buildLabeledParagraph(bulletText, mathMode, isStep ? 420 : 240, 40));
        i++;
        continue;
      }

      const bulletLevel = indentSpaces >= 2 || markerChar === '+' || markerChar === '▪' ? 1 : 0;

      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(bulletText, mathMode, BODY_SIZE),
          numbering: { reference: 'lesson-bullets', level: bulletLevel },
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 288, after: 60 },
        })
      );
      i++;
      continue;
    }

    // Nhãn cấu trúc đứng đầu dòng không có gạch đầu dòng (a) Mục tiêu:, Bước 1: ...)
    if (
      /^[a-d][.)]\s*(?:Mục tiêu|Nội dung|Sản phẩm|Tổ chức thực hiện)\b/i.test(plainTrimmed) ||
      /^Bước\s+\d+(?:\s*[:.)-]|\b)/i.test(plainTrimmed) ||
      /^★?\s*Dự kiến tình huống học sinh\b/i.test(plainTrimmed)
    ) {
      const isStep = /^Bước\s+\d+/i.test(plainTrimmed);
      children.push(
        buildLabeledParagraph(trimmed.replace(/^★\s*/, ''), mathMode, isStep ? 420 : 240, 50)
      );
      i++;
      continue;
    }

    // Danh sách đánh số (1. ..., 2. ...) — giữ số thứ tự và căn thụt gọn
    if (/^\d+\.\s+/.test(plainTrimmed)) {
      children.push(
        new Paragraph({
          children: parseInlineFormattingWithMath(trimmed, mathMode, BODY_SIZE),
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 288, after: 60 },
          indent: { left: 300 },
        })
      );
      i++;
      continue;
    }

    // Đoạn văn thông thường — Times New Roman 13pt, căn đều hai bên, giãn dòng 1.2
    children.push(
      new Paragraph({
        children: parseInlineFormattingWithMath(trimmed, mathMode, BODY_SIZE),
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: 288, after: 80 },
      })
    );
    i++;
  }

  return new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT,
            size: BODY_SIZE,
            color: TEXT_COLOR,
          },
          paragraph: {
            spacing: { line: 288, after: 80 },
          },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: 'lesson-bullets',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '–',
              alignment: AlignmentType.LEFT,
              style: {
                run: { font: FONT, size: BODY_SIZE, color: TEXT_COLOR },
                paragraph: {
                  indent: { left: 540, hanging: 240 },
                },
              },
            },
            {
              level: 1,
              format: LevelFormat.BULLET,
              text: '+',
              alignment: AlignmentType.LEFT,
              style: {
                run: { font: FONT, size: BODY_SIZE, color: TEXT_COLOR },
                paragraph: {
                  indent: { left: 900, hanging: 240 },
                },
              },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: {
              width: A4_WIDTH_DXA,
              height: A4_HEIGHT_DXA,
              orientation: PageOrientation.PORTRAIT,
            },
            margin: {
              top: MARGIN_TOP_DXA,
              right: MARGIN_RIGHT_DXA,
              bottom: MARGIN_BOTTOM_DXA,
              left: MARGIN_LEFT_DXA,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: FONT,
                    size: 24,
                    color: '555555',
                  }),
                ],
              }),
            ],
          }),
          first: new Footer({ children: [] }),
        },
        children,
      },
    ],
  });
}

/**
 * Generate and download a single DOCX file
 */
export async function generateDocx(
  content: string,
  fileName: string,
  mathMode: MathMode = 'omml'
) {
  const doc = buildDocument(content, mathMode);
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${fileName}.docx`);
}

/**
 * Get DOCX as Blob (for zip packaging)
 */
export async function getDocxBlob(
  content: string,
  mathMode: MathMode = 'omml'
): Promise<Blob> {
  const doc = buildDocument(content, mathMode);
  return await Packer.toBlob(doc);
}
