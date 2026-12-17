/**
 * Google AI API Key Validation & Masking Helpers (chuẩn api.md)
 * Chấp nhận cả key truyền thống (AIza... / AIzaSy...) và key mới (AQ...).
 */

export const GOOGLE_AI_API_KEY_PATTERN = /^(?:AIza|AQ)\S{10,}$/;

export const normalizeGoogleAiApiKey = (key: string): string => {
  return (key || '')
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/^(?:key|api[_-]?key)\s*[=:]\s*/i, '')
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/\s+/g, '');
};

export const isValidGoogleAiApiKey = (key: string): boolean => {
  return GOOGLE_AI_API_KEY_PATTERN.test(normalizeGoogleAiApiKey(key));
};

export const parseMultipleApiKeys = (input: string): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of (input || '').split(/[\r\n,;\s]+/)) {
    const clean = normalizeGoogleAiApiKey(token);
    if (isValidGoogleAiApiKey(clean) && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
};

/**
 * Che bớt API key khi hiển thị trên UI (AIzaSy...xxxx hoặc AQ...xxxx).
 * Tuyệt đối không log hoặc in nguyên văn API key ra màn hình.
 */
export const maskApiKey = (key: string): string => {
  const clean = normalizeGoogleAiApiKey(key);
  if (!clean) return '';
  if (clean.length <= 10) return `${clean.slice(0, 3)}...`;
  const prefix = clean.startsWith('AIzaSy')
    ? clean.slice(0, 6)
    : clean.startsWith('AIza')
      ? clean.slice(0, 4)
      : clean.slice(0, 2);
  return `${prefix}...${clean.slice(-4)}`;
};
