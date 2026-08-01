export const APP_NAME = "TRỢ LÝ TẠO GIÁO ÁN";

export const MODELS = [
  { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', desc: 'Chất lượng cao nhất — mặc định' },
  { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', desc: 'Mạnh, ổn định, dự phòng chất lượng cao' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', desc: 'Nhanh, tiết kiệm, phù hợp tài liệu dài' },
  { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', desc: 'Dự phòng tương thích' },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', desc: 'Dự phòng cũ, sắp ngừng hỗ trợ' },
];

export const DEFAULT_MODEL = 'gemini-3.6-flash';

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
