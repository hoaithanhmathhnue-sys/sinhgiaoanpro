import { GoogleGenAI } from "@google/genai";
import { LessonInfo } from "../types";
import { MODELS, LESSON_STRUCTURE_PROMPT } from "../utils/constants";

const FALLBACK_MODELS = MODELS.map(m => m.id);

export class GeminiService {
  private genAI: GoogleGenAI;
  private modelName: string;

  constructor(apiKey: string, model: string = 'gemini-2.5-flash') {
    this.genAI = new GoogleGenAI({ apiKey });
    this.modelName = model;
  }

  /**
   * Try calling the API with fallback models
   */
  private async callWithFallback(
    fn: (modelName: string) => Promise<string>,
    maxRetries: number = 2
  ): Promise<string> {
    const modelsToTry = [
      this.modelName,
      ...FALLBACK_MODELS.filter(m => m !== this.modelName)
    ];

    let lastError: any;

    for (const model of modelsToTry) {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          return await fn(model);
        } catch (err: any) {
          lastError = err;
          const message = err?.message || '';

          // If quota exhausted, try next model immediately
          if (message.includes('429') || message.includes('quota') || message.includes('RESOURCE_EXHAUSTED')) {
            console.warn(`Model ${model} quota exhausted, trying next...`);
            break; // Break retry loop, try next model
          }

          // Other errors: retry with same model
          if (attempt < maxRetries) {
            console.warn(`Retry ${attempt + 1} for model ${model}:`, message);
            await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
          }
        }
      }
    }

    throw lastError || new Error("Tất cả model đều lỗi. Vui lòng kiểm tra API key hoặc thử lại sau.");
  }

  /**
   * Strip markdown code fences from JSON response
   */
  private stripCodeFences(text: string): string {
    return text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  async analyzeSample(sampleText: string): Promise<string> {
    return this.callWithFallback(async (model) => {
      const prompt = `Phân tích cấu trúc giáo án mẫu sau đây. Trích xuất:
1. Cấu trúc header (trường, tổ, GV, bảng ngày)
2. Các phần chính (I, II, III) và phần con
3. Format đặc biệt (bảng, bullet, bold/italic)
4. Thời lượng mỗi hoạt động

Nội dung file mẫu:
${sampleText}`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
      });

      return response.text || "";
    });
  }

  async extractSchedule(scheduleText: string): Promise<LessonInfo[]> {
    const resultText = await this.callWithFallback(async (model) => {
      const prompt = `Phân tích kế hoạch giảng dạy sau. Trích xuất danh sách các tiết dạy dưới dạng JSON array:
[{"tiet": 1, "tuan": 1, "ngay_day": "...", "noi_dung": "...", "ghi_chu": "..."}]

CHÚ Ý:
- "tiet" là số thứ tự tiết (number)
- "tuan" là tuần thứ mấy (number)
- "ngay_day" là ngày dạy (string)
- "noi_dung" là nội dung/tên bài (string)
- "ghi_chu" là ghi chú thêm nếu có (string, có thể rỗng)

Nội dung kế hoạch:
${scheduleText}

Chỉ trả về JSON array, không kèm văn bản khác. Không wrap trong markdown code block.`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: { responseMimeType: "application/json" }
      });

      return response.text || "[]";
    });

    try {
      const cleaned = this.stripCodeFences(resultText);
      const parsed = JSON.parse(cleaned);
      
      // Validate structure
      if (!Array.isArray(parsed)) {
        console.error("Schedule response is not an array:", parsed);
        return [];
      }
      
      return parsed.map((item: any, idx: number) => ({
        tiet: item.tiet ?? idx + 1,
        tuan: item.tuan ?? 1,
        ngay_day: item.ngay_day ?? '',
        noi_dung: item.noi_dung ?? `Tiết ${idx + 1}`,
        ghi_chu: item.ghi_chu ?? '',
      }));
    } catch (e) {
      console.error("Failed to parse schedule JSON:", e, "Raw:", resultText);
      return [];
    }
  }

  async generateLesson(
    lesson: LessonInfo, 
    structure: string, 
    schoolInfo: { school: string, dept: string, teacher: string, year: string, level?: string, classLevel?: string, subjectName?: string },
    referenceText?: string,
    teachingMethodsPrompt?: string,
    competenciesPrompt?: string
  ): Promise<string> {
    return this.callWithFallback(async (model) => {
      const subjectLabel = schoolInfo.subjectName || 'môn học';
      const prompt = `Viết giáo án ${subjectLabel} chi tiết cho Tiết ${lesson.tiet}: ${lesson.noi_dung}.

Tuân thủ CHÍNH XÁC cấu trúc chuẩn sau:
${LESSON_STRUCTURE_PROMPT}

Cấu trúc phân tích từ giáo án mẫu:
${structure}

Thông tin bổ sung:
- Môn học: ${subjectLabel}
- Cấp học: ${schoolInfo.level || '[Cấp học]'}
- Lớp: ${schoolInfo.classLevel || '[Lớp]'}
- Trường: ${schoolInfo.school || '[Tên trường]'}
- Tổ bộ môn: ${schoolInfo.dept || '[Tổ bộ môn]'}
- Giáo viên: ${schoolInfo.teacher || '[Tên GV]'}
- Năm học: ${schoolInfo.year || '2025-2026'}
- Ngày dạy: ${lesson.ngay_day || '[Ngày dạy]'}
- Tuần: ${lesson.tuan || '[Tuần]'}
${lesson.ghi_chu ? `\n⚠️ CHỦ ĐỀ BẮT BUỘC: ${lesson.ghi_chu}\nGiáo án PHẢI thuộc chủ đề này. Mọi hoạt động, bài tập, nội dung đều phải xoay quanh chủ đề trên.` : ''}

⚠️ NỘI DUNG PHẢI PHÙ HỢP CẤP HỌC ${schoolInfo.level || ''} VÀ ĐỐI TƯỢNG ${schoolInfo.classLevel || ''}. Độ khó bài tập, ngôn ngữ, thời lượng phải tương xứng lứa tuổi học sinh.

YÊU CẦU BẮT BUỘC:
- Mỗi hoạt động A/B/C/D có đủ 4 mục: a) Mục tiêu, b) Nội dung, c) Sản phẩm, d) Tổ chức thực hiện
- Mục d luôn có 4 bước: Bước 1, Bước 2, Bước 3, Bước 4
- Nội dung bài tập chi tiết, cụ thể, phù hợp NỘI DUNG TIẾT DẠY và ĐẶC THÙ MÔN ${subjectLabel.toUpperCase()}
- Đủ 7-8 trang khi in A4
- Phần Hướng dẫn về nhà: 5-7 gạch đầu dòng
- Ngôn ngữ: Tiếng Việt chuẩn giáo dục
- Dùng markdown formatting: **bold** cho tiêu đề, - cho bullet, | | cho bảng
- Năng lực đặc thù phải PHÙ HỢP với môn ${subjectLabel} (KHÔNG dùng năng lực của môn khác)
${teachingMethodsPrompt || ''}
${competenciesPrompt || ''}

${referenceText ? `Tài liệu tham khảo bổ sung:\n${referenceText}` : ''}`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
      });

      return response.text || "";
    });
  }
}

