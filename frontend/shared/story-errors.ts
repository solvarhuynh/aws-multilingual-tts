export function storyItemError(code?: string | null): string {
  switch (code) {
    case 'EMOTION_UNAVAILABLE':
      return 'Chưa nhận diện được cảm xúc bằng Gemini. Chọn sắc thái Tự nhiên hoặc một sắc thái cụ thể trong Giọng kể, rồi tạo lần mới.';
    case 'EMOTION_NOT_CONFIGURED':
      return 'Máy chủ chưa bật nhận diện cảm xúc. Chọn sắc thái Tự nhiên hoặc một sắc thái cụ thể, rồi tạo lần mới.';
    case 'EMOTION_QUOTA':
      return 'Đã hết lượt nhận diện cảm xúc hôm nay. Chọn sắc thái Tự nhiên hoặc một sắc thái cụ thể, rồi tạo lần mới.';
    case 'GEMINI_TTS_QUOTA':
      return 'Gemini đang giới hạn lượt hoặc hết quota. Thử lại sau, hoặc tạo kế hoạch mới bằng Azure Speech.';
    default:
      return code ? `Chưa tạo được âm thanh (${code}). Kiểm tra cấu hình trước khi thử lại.` : 'Chưa tạo được âm thanh. Kiểm tra kết nối và cấu hình trước khi thử lại.';
  }
}
