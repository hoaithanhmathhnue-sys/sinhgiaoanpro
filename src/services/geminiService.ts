import { GoogleGenAI } from "@google/genai";
import { LessonInfo } from "../types";
import { MODELS, LESSON_STRUCTURE_PROMPT } from "../utils/constants";
import { formatAIContentForPrompt } from "../data/aiCompetencyDB";
import { LessonType, getStructurePromptForType, getTypeSpecificInstructions } from "../data/lessonTypeDB";

const FALLBACK_MODELS = MODELS.map(m => m.id);

export type ApiErrorType = 'INVALID_API_KEY' | 'QUOTA_EXCEEDED' | 'MODEL_OVERLOADED' | 'NOT_FOUND' | 'UNKNOWN';

export const parseApiError = (error: any): ApiErrorType => {
  const message = error?.message || error?.toString() || '';
  const serialized = JSON.stringify(error) || '';

  // Auth/Key errors: 401, 403, API_KEY_INVALID, PERMISSION_DENIED
  if (
    serialized.includes('401') ||
    serialized.includes('403') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API key not valid') ||
    message.includes('PERMISSION_DENIED')
  ) {
    return 'INVALID_API_KEY';
  }

  // Quota errors: 429, RESOURCE_EXHAUSTED
  if (
    serialized.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.toLowerCase().includes('quota')
  ) {
    return 'QUOTA_EXCEEDED';
  }

  // Model overloaded/unavailable: 503, UNAVAILABLE, high demand, overloaded, try again later, 500 INTERNAL, 504 DEADLINE_EXCEEDED
  if (
    serialized.includes('503') ||
    serialized.includes('500') ||
    serialized.includes('504') ||
    message.includes('UNAVAILABLE') ||
    message.includes('INTERNAL') ||
    message.includes('DEADLINE_EXCEEDED') ||
    message.toLowerCase().includes('high demand') ||
    message.toLowerCase().includes('overloaded') ||
    message.toLowerCase().includes('try again later') ||
    message.toLowerCase().includes('temporarily unavailable')
  ) {
    return 'MODEL_OVERLOADED';
  }

  // Not found/deprecated: 404, NOT_FOUND
  if (
    serialized.includes('404') ||
    message.includes('NOT_FOUND') ||
    message.toLowerCase().includes('not found')
  ) {
    return 'NOT_FOUND';
  }

  return 'UNKNOWN';
};

export class GeminiService {
  private genAI: GoogleGenAI;
  private modelName: string;

  constructor(apiKey: string, model: string = 'gemini-3.5-flash') {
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
          const errorType = parseApiError(err);

          // If API key invalid, stop immediately
          if (errorType === 'INVALID_API_KEY') {
            throw new Error(this.formatError(err));
          }

          // If model not found (404), try next model immediately
          if (errorType === 'NOT_FOUND') {
            console.warn(`Model ${model} không tồn tại hoặc đã ngừng hoạt động (404), chuyển sang model khác...`);
            break;
          }

          // If quota exhausted (429), try next model immediately
          if (errorType === 'QUOTA_EXCEEDED') {
            console.warn(`Model ${model} hết quota hoặc vượt tần suất giới hạn (429), chuyển sang model khác...`);
            break;
          }

          // If model overloaded/unavailable, retry with same model if we have attempts left, else try next model
          if (errorType === 'MODEL_OVERLOADED') {
            console.warn(`Model ${model} đang quá tải hoặc tạm thời không khả dụng (MODEL_OVERLOADED).`);
            if (attempt < maxRetries) {
              console.warn(`Thử lại lần ${attempt + 1} cho model ${model} sau 1 giây...`);
              await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            } else {
              console.warn(`Chuyển sang model dự phòng tiếp theo...`);
              break;
            }
          } else {
            // Other errors: retry if attempts left
            if (attempt < maxRetries) {
              console.warn(`Thử lại lần ${attempt + 1} cho model ${model} do lỗi khác:`, err?.message || err);
              await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            }
          }
        }
      }
    }

    throw new Error(this.formatError(lastError));
  }

  /**
   * Format user-friendly error messages
   */
  private formatError(err: any): string {
    const errorType = parseApiError(err);
    const message = err?.message || err?.toString() || '';

    if (errorType === 'INVALID_API_KEY') {
      if (message.includes('PERMISSION_DENIED') || message.includes('403')) {
        return 'API key không có quyền truy cập Gemini API. Hãy tạo auth key mới trong Google AI Studio.';
      }
      return 'API Key không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại trong phần Cài đặt.';
    }

    if (errorType === 'QUOTA_EXCEEDED') {
      return 'Đã hết quota hoặc vượt giới hạn tốc độ API. Vui lòng đợi một lúc rồi thử lại.';
    }

    if (errorType === 'MODEL_OVERLOADED') {
      return 'Model Google đang quá tải hoặc tạm thời không khả dụng. App đang thử model dự phòng.';
    }

    if (errorType === 'NOT_FOUND') {
      return 'Model AI không khả dụng hoặc đã ngừng hoạt động. Hệ thống đang tự động chuyển sang model khác.';
    }

    return message || 'Đã có lỗi xảy ra. Vui lòng thử lại.';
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

  /**
   * Build content parts — supports text + optional image (multimodal)
   */
  private buildParts(prompt: string, imageData?: { base64: string; mimeType: string }): any[] {
    const parts: any[] = [{ text: prompt }];
    if (imageData) {
      parts.push({
        inlineData: { data: imageData.base64, mimeType: imageData.mimeType }
      });
    }
    return parts;
  }

  /**
   * Analyze sample lesson plan — supports text or image input
   */
  async analyzeSample(
    sampleText: string,
    imageData?: { base64: string; mimeType: string }
  ): Promise<string> {
    return this.callWithFallback(async (model) => {
      const prompt = `Phân tích cấu trúc giáo án mẫu sau đây. Trích xuất:
1. Cấu trúc header (trường, tổ, GV, bảng ngày)
2. Các phần chính (I, II, III) và phần con
3. Format đặc biệt (bảng, bullet, bold/italic)
4. Thời lượng mỗi hoạt động
${sampleText ? `\nNội dung file mẫu:\n${sampleText}` : '\nPhân tích từ ảnh giáo án đính kèm.'}`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: this.buildParts(prompt, imageData) }],
      });

      return response.text || "";
    });
  }

  /**
   * Extract schedule from plan file — supports text or image input
   */
  async extractSchedule(
    scheduleText: string,
    imageData?: { base64: string; mimeType: string }
  ): Promise<LessonInfo[]> {
    const resultText = await this.callWithFallback(async (model) => {
      const prompt = `Phân tích kế hoạch giảng dạy sau. Trích xuất danh sách các tiết dạy dưới dạng JSON array:
[{"tiet": 1, "tuan": 1, "ngay_day": "...", "noi_dung": "...", "ghi_chu": "..."}]

CHÚ Ý:
- "tiet" là số thứ tự tiết (number)
- "tuan" là tuần thứ mấy (number)
- "ngay_day" là ngày dạy (string)
- "noi_dung" là nội dung/tên bài (string)
- "ghi_chu" là ghi chú thêm nếu có (string, có thể rỗng)
${scheduleText ? `\nNội dung kế hoạch:\n${scheduleText}` : '\nPhân tích từ ảnh kế hoạch đính kèm.'}

Chỉ trả về JSON array, không kèm văn bản khác. Không wrap trong markdown code block.`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: this.buildParts(prompt, imageData) }],
        config: { responseMimeType: "application/json" }
      });

      return response.text || "[]";
    });

    try {
      const cleaned = this.stripCodeFences(resultText);
      const parsed = JSON.parse(cleaned);
      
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

  /**
   * Generate a full lesson plan
   */
  async generateLesson(
    lesson: LessonInfo, 
    structure: string, 
    schoolInfo: { school: string, dept: string, teacher: string, year: string, level?: string, classLevel?: string, subjectName?: string, enableAiCompetency?: boolean, lessonType?: LessonType },
    referenceText?: string,
    textbookText?: string,
    teachingMethodsPrompt?: string,
    competenciesPrompt?: string,
    teacherIdeasPrompt?: string
  ): Promise<string> {
    return this.callWithFallback(async (model) => {
      const subjectLabel = schoolInfo.subjectName || 'môn học';
      
      // Detect "SOẠN THEO BÀI | THỜI LƯỢNG: X tiết" from ghi_chu
      const thoiLuongMatch = lesson.ghi_chu?.match(/THỜI LƯỢNG:\s*(\d+)\s*tiết/i);
      const isSoanTheoBai = lesson.ghi_chu?.includes('SOẠN THEO BÀI');
      const thoiLuong = thoiLuongMatch ? parseInt(thoiLuongMatch[1]) : 1;
      
      // Extract noi dung chi tiet if present
      const noiDungMatch = lesson.ghi_chu?.match(/Nội dung chi tiết:\s*(.+?)(?:\s*\||$)/);
      const noiDungChiTiet = noiDungMatch ? noiDungMatch[1].trim() : '';

      let lessonHeader: string;
      let thoiLuongPrompt = '';

      if (isSoanTheoBai) {
        lessonHeader = `Viết giáo án ${subjectLabel} chi tiết cho bài: ${lesson.noi_dung}.`;
        thoiLuongPrompt = `
⚠️ THỜI LƯỢNG BÀI HỌC: ${thoiLuong} tiết
- Giáo án này cho BÀI HỌC trọn vẹn, KHÔNG phải 1 tiết đơn lẻ.
- Thời lượng ${thoiLuong} tiết → nội dung phải ĐẦY ĐỦ, CỤ THỂ, CHI TIẾT tương xứng.
- ${thoiLuong >= 3 ? 'Bài dài — cần nhiều hoạt động đa dạng, bài tập phong phú, nội dung mở rộng sâu.' : thoiLuong >= 2 ? 'Bài 2 tiết — nội dung vừa đủ chi tiết, có phần luyện tập kỹ.' : 'Bài 1 tiết — nội dung cô đọng, trọng tâm.'}
- KHÔNG cần chú thích từng hoạt động kéo dài bao nhiêu phút.
- Số trang in A4 tương ứng: khoảng ${Math.max(6, thoiLuong * 4)}-${Math.max(8, thoiLuong * 5)} trang.
${noiDungChiTiet ? `\n📝 NỘI DUNG CHI TIẾT ĐƯỢC CUNG CẤP:\n${noiDungChiTiet}\nGiáo án PHẢI bám sát nội dung chi tiết trên.` : ''}`;
      } else {
        lessonHeader = `Viết giáo án ${subjectLabel} chi tiết cho Tiết ${lesson.tiet}: ${lesson.noi_dung}.`;
      }

      // Chọn cấu trúc chuẩn theo loại giáo án
      const currentLessonType = schoolInfo.lessonType || 'standard';
      const typeStructure = getStructurePromptForType(currentLessonType);
      const typeInstructions = getTypeSpecificInstructions(currentLessonType);
      const structureToUse = typeStructure || LESSON_STRUCTURE_PROMPT;

      const prompt = `${lessonHeader}
${typeInstructions}

Tuân thủ CHÍNH XÁC cấu trúc chuẩn sau:
${structureToUse}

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
${thoiLuongPrompt}
${lesson.ghi_chu && !isSoanTheoBai ? `\n⚠️ CHỦ ĐỀ BẮT BUỘC: ${lesson.ghi_chu}\nGiáo án PHẢI thuộc chủ đề này. Mọi hoạt động, bài tập, nội dung đều phải xoay quanh chủ đề trên.` : ''}

⚠️ NỘI DUNG PHẢI PHÙ HỢP CẤP HỌC ${schoolInfo.level || ''} VÀ ĐỐI TƯỢNG ${schoolInfo.classLevel || ''}. Độ khó bài tập, ngôn ngữ, thời lượng phải tương xứng lứa tuổi học sinh.

YÊU CẦU BẮT BUỘC:
- Mỗi hoạt động A/B/C/D có đủ 4 mục: a) Mục tiêu, b) Nội dung, c) Sản phẩm, d) Tổ chức thực hiện
- Mục d luôn có 4 bước: Bước 1, Bước 2, Bước 3, Bước 4
- Nội dung bài tập chi tiết, cụ thể, phù hợp NỘI DUNG TIẾT DẠY và ĐẶC THÙ MÔN ${subjectLabel.toUpperCase()}
${isSoanTheoBai ? '' : '- Đủ 7-8 trang khi in A4'}
- Phần Hướng dẫn về nhà: 5-7 gạch đầu dòng
- Ngôn ngữ: Tiếng Việt chuẩn giáo dục
- Dùng markdown formatting: **bold** cho tiêu đề, - cho bullet, | | cho bảng
- TUYỆT ĐỐI KHÔNG dùng HTML tags (<p>, <b>, <font>, <br>, <table>, <tr>, <td>...). CHỈ dùng markdown thuần.
- TUYỆT ĐỐI KHÔNG in mã nội bộ, mã trích dẫn hệ thống vào giáo án. Cấm các mã dạng: THPT_NL_CHUNG_xx, THPT_PC_xx, THCS_NL_xx, TH_PC_xx, [A1], [C2], (Theo QĐ 3439/QĐ-BGDĐT), YCCD, v.v. Chỉ viết NỘI DUNG bằng ngôn ngữ tự nhiên.
- TUYỆT ĐỐI KHÔNG dùng dấu gạch ngang "------" hay "--------" làm nội dung ô bảng hoặc placeholder. Nếu ô bảng chưa có dữ liệu, viết nội dung mẫu cụ thể hoặc để trống.
- Các công thức toán học, vật lý, hóa học PHẢI viết bằng cú pháp LaTeX chuẩn:
  + Công thức inline (trong dòng văn bản): dùng $...$ ví dụ: $\\frac{1}{2}mv^2$, $\\sqrt{x^2+y^2}$, $a^2 + b^2 = c^2$
  + Công thức hiển thị riêng dòng: dùng $$...$$ ví dụ: $$F = ma$$, $$E = mc^2$$
  + Dùng \\frac{}{} cho phân số, \\sqrt{} cho căn, ^{} cho mũ, _{} cho chỉ số, \\alpha \\beta \\pi cho ký hiệu Hy Lạp
  + KHÔNG viết công thức dạng text thô (ví dụ: KHÔNG viết "x^2" mà phải viết "$x^{2}$")
- Năng lực đặc thù phải PHÙ HỢP với môn ${subjectLabel} (KHÔNG dùng năng lực của môn khác)
${schoolInfo.enableAiCompetency ? (() => {
  // Parse grade from classLevel (e.g. "Lớp 7" → 7, "Lớp 10" → 10)
  const gradeMatch = (schoolInfo.classLevel || '').match(/(\d+)/);
  const grade = gradeMatch ? parseInt(gradeMatch[1]) : 0;
  const aiFrameworkData = grade > 0 ? formatAIContentForPrompt(grade, subjectLabel) : '';
  return `
🤖 NĂNG LỰC TRÍ TUỆ NHÂN TẠO (AI) - TÍCH HỢP VÀO GIÁO ÁN (Theo QĐ 3439/QĐ-BGDĐT):

${aiFrameworkData}

📋 CÁCH TÍCH HỢP NĂNG LỰC AI VÀO GIÁO ÁN:

═══════════════════════════════════════════════════════════
📍 VỊ TRÍ 1: PHẦN I. MỤC TIÊU (Năng lực AI NGAY SAU Năng lực số)
═══════════════════════════════════════════════════════════
- Trong phần I. MỤC TIÊU, SAU mục NLS (nếu có), thêm:
  - Năng lực trí tuệ nhân tạo (AI) (Theo QĐ 3439/QĐ-BGDĐT):
    + [Mã chủ đề]: Nội dung năng lực AI cụ thể cho lớp ${grade > 0 ? grade : schoolInfo.classLevel || ''}

- VÍ DỤ ĐÚNG:
  - Năng lực trí tuệ nhân tạo (AI) (Theo QĐ 3439/QĐ-BGDĐT):
    + [A1] Tính chủ động của con người: (nội dung cụ thể phù hợp bài học)
    + [C2] Ứng dụng AI trong học tập: (nội dung cụ thể phù hợp bài học)

═══════════════════════════════════════════════════════════
📍 VỊ TRÍ 2: CÁC HOẠT ĐỘNG DẠY HỌC (PHÂN BỔ ĐỀU)
═══════════════════════════════════════════════════════════
- NLS và NL AI nên được phân bổ vào CÁC HOẠT ĐỘNG KHÁC NHAU
- KHÔNG đặt NL AI ngay sau NLS trong cùng một hoạt động
- Phân bổ đều: Nếu NLS ở Hoạt động 2, thì NL AI ở Hoạt động 3 hoặc 4

📝 QUY TẮC:
- Chỉ tích hợp 2-3 nội dung AI phù hợp nhất với nội dung bài học
- Hoạt động AI phải thực tế, khả thi trong điều kiện trường học Việt Nam
- Hướng dẫn HS sử dụng AI có trách nhiệm, biết phản biện kết quả AI
- Đề xuất phần mềm, ứng dụng CNTT phù hợp với nội dung bài dạy
- Lưu ý đạo đức sử dụng AI trong học tập (không gian lận, trích dẫn nguồn)
- Năng lực AI phải đúng theo nội dung QĐ3439 cho lớp đang soạn
`;
})() : ''}
${teachingMethodsPrompt || ''}
${competenciesPrompt || ''}

${textbookText ? `📖 NỘI DUNG SÁCH GIÁO KHOA (BẮT BUỘC BÁM SÁT):
Dưới đây là nội dung bài học trong sách giáo khoa. Giáo án PHẢI:
- Bám sát CÁC MỤC, CÁC PHẦN trong nội dung SGK bên dưới
- Sử dụng ĐÚNG các thuật ngữ, định nghĩa, ví dụ trong SGK
- Các hoạt động dạy học phải XOAY QUANH nội dung SGK
- Bài tập phải PHÙ HỢP với mức độ kiến thức trong SGK

${textbookText}` : ''}

${referenceText ? `Tài liệu tham khảo bổ sung:\n${referenceText}` : ''}

${teacherIdeasPrompt ? `
⚠️ YÊ U CẦU ĐẶC BIỆT TỪ GIÁO VIÊN — BẮT BUỘC THỰC HIỆN:
Giáo viên đã yêu cầu tích hợp các nội dung sau vào giáo án. BẠN PHẢI đưa CHÍNH XÁC các nội dung này vào phần phù hợp nhất của giáo án (hoạt động khởi động / hình thành kiến thức / luyện tập / vận dụng).
KHÔNG được bỏ qua hay thay đổi nội dung giáo viên yêu cầu.

${teacherIdeasPrompt}
` : ''}`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
      });

      return this.cleanGeneratedContent(response.text || "");
    });
  }

  /**
   * Post-process: loại bỏ mã nội bộ, dấu gạch ngang thừa, trích dẫn hệ thống
   */
  private cleanGeneratedContent(content: string): string {
    return content
      // Loại bỏ mã ID nội bộ: (THPT_NL_CHUNG_03), (THPT_PC_CHAM_CHI), etc.
      .replace(/\s*\((?:THPT|THCS|TH)_(?:NL|PC|NLS)[A-Z0-9_]*\)/g, '')
      // Loại bỏ mã [A1], [C2], [B3] etc. (mã AI competency)
      .replace(/\s*\[[A-Z]\d+\]\s*/g, ' ')
      // Loại bỏ (Theo QĐ 3439/QĐ-BGDĐT) và tương tự
      .replace(/\s*\(Theo QĐ \d+\/QĐ-BGDĐT\)/g, '')
      // Loại bỏ dãy dấu gạch ngang dài trong ô bảng (>= 3 dấu gạch liên tiếp)
      .replace(/\|\s*-{3,}\s*/g, '| ')
      .replace(/-{4,}/g, '')
      // Clean up khoảng trắng thừa
      .replace(/ {3,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n');
  }

  /**
   * Suggest teaching methods, techniques, and activities based on content
   */
  async suggestMethods(
    subjectName: string,
    lessonContent: string,
    availableMethods: { id: string; name: string }[],
    availableTechniques: { id: string; name: string; group: string }[],
    availableActivities: string[]
  ): Promise<{ methodIds: string[]; techniqueIds: string[]; activities: string[] }> {
    const resultText = await this.callWithFallback(async (model) => {
      const prompt = `Bạn là chuyên gia giáo dục Việt Nam. Dựa trên thông tin bên dưới, hãy GỢI Ý các phương pháp dạy học, kĩ thuật dạy học, và hoạt động đặc thù PHÙ HỢP NHẤT.

MÔN HỌC: ${subjectName || 'Chưa xác định'}

NỘI DUNG BÀI HỌC ĐÃ PHÂN TÍCH:
${lessonContent || '(Chưa có nội dung)'}

DANH SÁCH PHƯƠNG PHÁP CÓ SẴN (chọn 3-5 cái phù hợp nhất):
${availableMethods.map(m => `- id: "${m.id}" → ${m.name}`).join('\n')}

DANH SÁCH KĨ THUẬT DẠY HỌC (chọn 4-6 cái phù hợp nhất, cần đa dạng nhóm):
${availableTechniques.map(t => `- id: "${t.id}" (${t.group}) → ${t.name}`).join('\n')}

DANH SÁCH HOẠT ĐỘNG ĐẶC THÙ MÔN HỌC (chọn 3-5 cái phù hợp nhất):
${availableActivities.map(a => `- "${a}"`).join('\n')}

Trả về JSON đúng format:
{"methodIds": ["id1", "id2", ...], "techniqueIds": ["id1", "id2", ...], "activities": ["act1", "act2", ...]}

Chỉ trả về JSON, không kèm giải thích.`;

      const response = await this.genAI.models.generateContent({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: { responseMimeType: "application/json" }
      });

      return response.text || "{}";
    });

    try {
      const cleaned = this.stripCodeFences(resultText);
      const parsed = JSON.parse(cleaned);
      return {
        methodIds: Array.isArray(parsed.methodIds) ? parsed.methodIds : [],
        techniqueIds: Array.isArray(parsed.techniqueIds) ? parsed.techniqueIds : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      };
    } catch (e) {
      console.error("Failed to parse suggestMethods JSON:", e, "Raw:", resultText);
      return { methodIds: [], techniqueIds: [], activities: [] };
    }
  }
}
