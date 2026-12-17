import { GOOGLE_AI_API_KEY_PATTERN } from '../services/apiKeyValidation';

export const APP_NAME = 'TRỢ LÝ TẠO GIÁO ÁN';

export type AiProvider = 'gemini' | 'agent-platform';

export interface ModelOption {
  id: string;
  name: string;
  desc: string;
  badge?: string;
  provider: AiProvider;
}

/**
 * Chuỗi model Gemini API miễn phí (Free Tier) chuẩn v5.0 (cập nhật 24/11/2026).
 * Không chứa model deprecated/auto-route trùng quota (đã xóa 3.7-flash, 3.5-flash, 2.5-flash, 2.5-pro).
 */
export const GEMINI_MODELS: ModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    desc: 'Mặc định khuyên dùng (GA 11/2026) — Free Tier, giảm >5x ảo giác, bám cấu trúc cực tốt',
    badge: 'Mặc định • Miễn phí',
    provider: 'gemini',
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    desc: 'Dự phòng #2 (GA 09/2026) — Free Tier, rất ổn định cho giáo án dài',
    badge: 'Miễn phí',
    provider: 'gemini',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    desc: 'Nhanh nhất, chịu tải cực lớn, quota rộng khi giờ cao điểm — Free Tier',
    badge: 'Siêu nhanh',
    provider: 'gemini',
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    desc: 'Dự phòng cân bằng đa bước, có hạn mức Free Tier riêng biệt',
    badge: 'Miễn phí',
    provider: 'gemini',
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash-Lite',
    desc: 'Dự phòng nhẹ, tách riêng hạn mức — Free Tier',
    badge: 'Miễn phí',
    provider: 'gemini',
  },
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash (Preview)',
    desc: 'Dự phòng cuối dòng 3 có hỗ trợ Free Tier',
    badge: 'Dự phòng cuối',
    provider: 'gemini',
  },
];

/**
 * Danh sách model Agent Platform API (Google Cloud Express Mode — chuẩn v5.0).
 */
export const AGENT_PLATFORM_MODELS: ModelOption[] = [
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash (Preview)',
    desc: 'Mặc định Agent Platform — tương thích trực tiếp Express Mode',
    badge: 'Mặc định',
    provider: 'agent-platform',
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    desc: 'Nhanh, ổn định trên Agent Platform API',
    provider: 'agent-platform',
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash-Lite',
    desc: 'Tốc độ cao, chi phí tối ưu trên Agent Platform API',
    provider: 'agent-platform',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    desc: 'Suy luận mạnh, xử lý tài liệu dài trên Agent Platform API',
    provider: 'agent-platform',
  },
  {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro Preview',
    desc: 'Thế hệ 3 Pro trên Agent Platform API',
    provider: 'agent-platform',
  },
];

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_AGENT_PLATFORM_MODEL = 'gemini-3-flash-preview';
export const DEFAULT_MODEL = DEFAULT_GEMINI_MODEL;

export const FALLBACK_MODELS: readonly string[] = [
  'gemini-4-hydrogen',      // New GA (11/2026): mặc định khuyên dùng, Free Tier
  'gemini-3.8-flash',       // Stable GA (09/2026): dự phòng chất lượng cao, Free Tier
  'gemini-3.5-flash-lite',  // Stable GA (07/2026): nhanh nhất, chịu tải cao, Free Tier
  'gemini-3.6-flash',       // Stable GA (07/2026): dự phòng cân bằng, Free Tier
  'gemini-3.1-flash-lite',  // Stable GA (05/2026): dự phòng nhẹ, Free Tier
  'gemini-3-flash-preview', // Preview: dự phòng cuối Free Tier
] as const;

export const GEMINI_FALLBACK_MODELS = FALLBACK_MODELS;

export const AGENT_PLATFORM_FALLBACK_MODELS: readonly string[] = [
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;

// Khóa lưu trữ chuẩn v5.0 & danh sách khóa cũ cần dọn khi di trú (api.md mục V.1)
export const GEMINI_MODEL_STORAGE_KEY = 'gemini_model_id_v4';
export const MODEL_STORAGE_KEY = GEMINI_MODEL_STORAGE_KEY;
export const AGENT_PLATFORM_MODEL_STORAGE_KEY = 'agent_platform_model_id_v4';
export const PROVIDER_STORAGE_KEY = 'google_ai_provider';

export const LEGACY_MODEL_STORAGE_KEYS: readonly string[] = [
  'gemini_model_id_v38',
  'GEMINI_MODEL_ID',
  'selected_model',
  'gemini_model',
];

/**
 * Kiểm tra model thuộc dòng Gemini 3 hoặc Gemini 4 (api.md mục IV.1).
 * TUYỆT ĐỐI KHÔNG gửi temperature, topP, topK, thinkingBudget, cached_content cho dòng này.
 */
export const isGemini3Or4 = (model: string): boolean => /^gemini-[34]/.test((model || '').trim());

/**
 * gemini-3.5-flash-lite và gemini-3.1-flash-lite mặc định minimal — không cần truyền thinkingLevel
 * để đạt tốc độ cao nhất và tránh lỗi tương thích (api.md mục IV.3).
 */
export const supportsExplicitThinkingLevel = (model: string): boolean =>
  isGemini3Or4(model) && !model.includes('flash-lite');

export { GOOGLE_AI_API_KEY_PATTERN };

export const LESSON_STRUCTURE_PROMPT = `
HEADER: Bảng 2 cột gồm Trường / Tổ / Họ và tên giáo viên / Ngày soạn / Ngày bắt đầu dạy / Thứ tự tiết
TIÊU ĐỀ: "TÊN BÀI DẠY: [Tên bài]"; Chương; Bài; Môn học/Hoạt động giáo dục; Lớp; Thời gian thực hiện

I. MỤC TIÊU
   1. Kiến thức, kĩ năng (3-5 yêu cầu cụ thể, có thể quan sát/đánh giá)
   2. Năng lực
      - Năng lực chung (3 mục: tự chủ/tự học, giao tiếp/hợp tác, giải quyết vấn đề)
      - Năng lực riêng/đặc thù môn học (3-4 biểu hiện gắn trực tiếp với bài)
      - Năng lực số (chỉ chọn nội dung phù hợp và khả thi)
   3. Phẩm chất (2-4 biểu hiện gắn với nhiệm vụ học tập)

II. THIẾT BỊ DẠY HỌC VÀ HỌC LIỆU
   1. Đối với giáo viên (ghi rõ phiếu, dữ liệu, thiết bị, phần mềm thực sự dùng)
   2. Đối với học sinh (ghi rõ SGK, dụng cụ, phần chuẩn bị)

III. TIẾN TRÌNH DẠY HỌC
   1. HOẠT ĐỘNG 1: KHỞI ĐỘNG (MỞ ĐẦU)
      a. Mục tiêu
      b. Nội dung: tình huống và 2-4 câu hỏi cụ thể
      c. Sản phẩm: câu trả lời/đáp án dự kiến cụ thể
      d. Tổ chức thực hiện đủ 4 bước: Chuyển giao; Thực hiện; Báo cáo, thảo luận; Kết luận, nhận định

   2. HOẠT ĐỘNG 2: HÌNH THÀNH KIẾN THỨC MỚI
      Hoạt động 2.1: [Đơn vị kiến thức thứ nhất]
         a. Mục tiêu | b. Nội dung/nhiệm vụ cụ thể | c. Sản phẩm/đáp án | d. Tổ chức thực hiện đủ 4 bước
      Hoạt động 2.2: [Đơn vị kiến thức thứ hai]
         a. Mục tiêu | b. Nội dung/nhiệm vụ cụ thể | c. Sản phẩm/đáp án | d. Tổ chức thực hiện đủ 4 bước
      Hoạt động 2.3: [Đơn vị kiến thức thứ ba hoặc ví dụ củng cố]
         a. Mục tiêu | b. Nội dung/nhiệm vụ cụ thể | c. Sản phẩm/đáp án | d. Tổ chức thực hiện đủ 4 bước

   3. HOẠT ĐỘNG 3: LUYỆN TẬP
      Hoạt động 3.1: Bài tập cơ bản/thông hiểu
         a. Mục tiêu | b. Đề bài đầy đủ | c. Đáp án/lời giải | d. Tổ chức thực hiện đủ 4 bước
      Hoạt động 3.2: Bài tập vận dụng/phân hóa
         a. Mục tiêu | b. Đề bài đầy đủ | c. Đáp án/lời giải | d. Tổ chức thực hiện đủ 4 bước

   4. HOẠT ĐỘNG 4: VẬN DỤNG
      a. Mục tiêu
      b. Nội dung: tình huống thực tiễn có dữ kiện và yêu cầu cụ thể
      c. Sản phẩm: kết quả cần nộp và tiêu chí đánh giá
      d. Tổ chức thực hiện đủ 4 bước

HƯỚNG DẪN VỀ NHÀ (5-7 gạch đầu dòng)
`;
