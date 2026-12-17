import JSZip from 'jszip';
import fileSaver from 'file-saver';
import { getDocxBlob, MathMode } from './docxGenerator';
import { GeneratedLesson } from '../types';

const saveAs: typeof fileSaver = (fileSaver as any).saveAs || fileSaver;

function sanitizeFileStem(name: string): string {
  return (name || 'Giao_an')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

export async function downloadAllAsZip(
  lessons: GeneratedLesson[],
  mathMode: MathMode = 'omml'
) {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const lesson of lessons) {
    if (lesson.status === 'completed' && lesson.content) {
      const blob = await getDocxBlob(lesson.content, mathMode);
      const baseStem =
        lesson.info.tiet > 0
          ? `Giao_an_tiet_${lesson.info.tiet.toString().padStart(2, '0')}`
          : `Giao_an_${sanitizeFileStem(lesson.info.noi_dung)}`;

      const count = usedNames.get(baseStem) || 0;
      usedNames.set(baseStem, count + 1);
      const uniqueStem = count === 0 ? baseStem : `${baseStem}_${count + 1}`;

      zip.file(`${uniqueStem}.docx`, blob);
    }
  }

  const content = await zip.generateAsync({ type: 'blob' });
  saveAs(content, 'Giao_an_tron_bo.zip');
}
