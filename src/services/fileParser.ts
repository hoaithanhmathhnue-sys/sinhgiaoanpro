import mammoth from 'mammoth';

/**
 * Parse a DOCX file and extract raw text
 */
async function parseDocxFile(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}

/**
 * Parse a PDF file and extract all text content
 * Uses dynamic import to avoid crashing the app if pdfjs-dist fails to load
 */
async function parsePdfFile(file: File): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist');
    
    // Configure worker — use CDN to avoid bundling issues
    pdfjsLib.GlobalWorkerOptions.workerSrc = 
      `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    
    const textParts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join(' ');
      textParts.push(pageText);
    }
    
    return textParts.join('\n');
  } catch (err) {
    console.error('PDF parsing error:', err);
    throw new Error('Không thể đọc file PDF. Vui lòng thử chuyển sang định dạng .docx.');
  }
}

/**
 * Universal file parser — supports .docx and .pdf
 */
export async function parseFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  
  if (name.endsWith('.pdf')) {
    return parsePdfFile(file);
  }
  
  if (name.endsWith('.docx') || name.endsWith('.doc')) {
    return parseDocxFile(file);
  }
  
  throw new Error(`Định dạng file không được hỗ trợ: ${file.name}. Chỉ hỗ trợ .docx và .pdf`);
}

// Keep backward compatibility
export { parseDocxFile as parseDocx };
