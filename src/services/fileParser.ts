import mammoth from 'mammoth';

/** Supported image MIME types */
const IMAGE_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Result from parsing a file — either text or image data */
export interface ParsedFile {
  type: 'text' | 'image';
  text?: string;
  imageData?: { base64: string; mimeType: string };
}

/** Check if file is an image */
export function isImageFile(file: File): boolean {
  const ext = getExt(file.name);
  return ext in IMAGE_MIMES;
}

function getExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

/** Convert file to base64 string */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      // Remove the data:...;base64, prefix
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Parse DOCX file → text */
async function parseDocxFile(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}

/** Parse PDF file → text (dynamic import) */
async function parsePdfFile(file: File): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist');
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
 * Universal file parser — supports .docx, .pdf, and images
 * Returns ParsedFile with either text or base64 image data
 */
export async function parseFileAdvanced(file: File): Promise<ParsedFile> {
  const ext = getExt(file.name);

  // Image files → return base64 for Gemini Vision
  if (ext in IMAGE_MIMES) {
    const base64 = await fileToBase64(file);
    return {
      type: 'image',
      imageData: { base64, mimeType: IMAGE_MIMES[ext] },
    };
  }

  // Document files → extract text
  let text: string;
  if (ext === '.pdf') {
    text = await parsePdfFile(file);
  } else if (ext === '.docx' || ext === '.doc') {
    text = await parseDocxFile(file);
  } else {
    throw new Error(`Định dạng không hỗ trợ: ${file.name}. Chỉ hỗ trợ .docx, .pdf, .png, .jpg, .webp`);
  }

  return { type: 'text', text };
}

/**
 * Simple parseFile — backward compatible, returns text only. 
 * For images, returns placeholder (use parseFileAdvanced instead).
 */
export async function parseFile(file: File): Promise<string> {
  const result = await parseFileAdvanced(file);
  if (result.type === 'image') {
    return `[FILE ẢNH: ${file.name}]`;
  }
  return result.text || '';
}

// Backward compat
export { parseDocxFile as parseDocx };
