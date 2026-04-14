export const APP_NAME = "TRỢ LÝ TẠO GIÁO ÁN";

export const MODELS = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', desc: 'Nhanh, ổn định — mặc định' },
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash', desc: 'Hiệu năng frontier-class, reasoning mạnh' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', desc: 'Tiết kiệm, ổn định (thay Flash Lite)' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', desc: 'Chất lượng cao nhất (bản trả phí)' },
];

export const DEFAULT_MODEL = 'gemini-2.5-flash';

export const LESSON_STRUCTURE_PROMPT = `
HEADER: Trường / Tổ bộ môn / GV / Bảng (Ngày soạn | Ngày dạy | Tuần | Lớp)
TIÊU ĐỀ: "TIẾT [số]: [Tên bài]" — centered, bold, size 14pt

I. MỤC TIÊU
   1. Về kiến thức (3-4 gạch đầu dòng)
   2. Năng lực
      - Năng lực chung (3 mục: tự chủ/tự học, giao tiếp/hợp tác, giải quyết vấn đề)
      - Năng lực đặc thù môn học (3-4 mục chuyên môn phù hợp với môn dạy)
   3. Phẩm chất (4-5 mục: chăm chỉ, trung thực, kỷ luật, trách nhiệm, tự tin)

II. THIẾT BỊ DẠY HỌC VÀ HỌC LIỆU
   1. Đối với giáo viên (4 gạch đầu dòng)
   2. Đối với học sinh (3 gạch đầu dòng)

III. TIẾN TRÌNH DẠY HỌC
   A. HOẠT ĐỘNG KHỞI ĐỘNG (5-10 phút)
      a. Mục tiêu
      b. Nội dung
      c. Sản phẩm
      d. Tổ chức thực hiện (4 bước)
   B. HOẠT ĐỘNG HÌNH THÀNH KIẾN THỨC (15-20 phút)
      a. Mục tiêu
      b. Nội dung
      c. Sản phẩm
      d. Tổ chức thực hiện (4 bước)
   C. HOẠT ĐỘNG LUYỆN TẬP (10-15 phút)
      a. Mục tiêu | b. Nội dung | c. Sản phẩm | d. Tổ chức thực hiện (4 bước)
   D. HOẠT ĐỘNG VẬN DỤNG (5-10 phút)
      a. Mục tiêu | b. Nội dung | c. Sản phẩm | d. Tổ chức thực hiện (4 bước)

HƯỚNG DẪN VỀ NHÀ (5-7 gạch đầu dòng)
`;

