export const APP_NAME = "Trợ Lý Tạo Giáo Án AI";

export const MODELS = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', desc: 'Cân bằng, nhanh chóng' },
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash', desc: 'Hiệu năng cao nhất' },
  { id: 'gemini-2.5-flash-lite-preview', name: 'Gemini 2.5 Flash Lite', desc: 'Tiết kiệm, ổn định' },
];

export const DEFAULT_MODEL = 'gemini-2.5-flash';

export const LESSON_STRUCTURE_PROMPT = `
HEADER: Trường / Tổ bộ môn / GV / Bảng (Ngày soạn | Ngày dạy | Tuần | Lớp)
TIÊU ĐỀ: "TIẾT [số]: [Tên bài]" — centered, bold, size 14pt

I. MỤC TIÊU
   1. Về kiến thức (3-4 gạch đầu dòng)
   2. Năng lực
      - Năng lực chung (3 mục: tự chủ/tự học, giao tiếp/hợp tác, giải quyết vấn đề)
      - Năng lực GDTC (3-4 mục chuyên môn)
   3. Phẩm chất (4-5 mục: chăm chỉ, trung thực, kỷ luật, trách nhiệm, tự tin)

II. THIẾT BỊ DẠY HỌC VÀ HỌC LIỆU
   1. Đối với giáo viên (4 gạch đầu dòng)
   2. Đối với học sinh (3 gạch đầu dòng)

III. TIẾN TRÌNH DẠY HỌC
   A. HOẠT ĐỘNG KHỞI ĐỘNG (15-20 phút)
      a. Mục tiêu
      b. Nội dung
      c. Sản phẩm
      d. Tổ chức thực hiện (4 bước)
   B. HOẠT ĐỘNG HÌNH THÀNH KIẾN THỨC VÀ LUYỆN TẬP (25-30 phút)
      a. Mục tiêu
      b. Nội dung
      c. Sản phẩm
      d. Tổ chức thực hiện (4 bước)
      + BẢNG LỖI SAI THƯỜNG MẮC & BIỆN PHÁP KHẮC PHỤC (bảng 2 cột)
   C. HOẠT ĐỘNG VẬN DỤNG (10-15 phút)
      a. Mục tiêu | b. Nội dung | c. Sản phẩm | d. Tổ chức thực hiện (4 bước)
   D. HOẠT ĐỘNG THƯ GIÃN VÀ HỒI PHỤC (10-15 phút)
      a. Mục tiêu | b. Nội dung | c. Sản phẩm | d. Tổ chức thực hiện (4 bước)

HƯỚNG DẪN VỀ NHÀ (5-7 gạch đầu dòng)
`;
