/**
 * Vercel Edge Function Proxy — Giữ kho API key dự phòng ngầm phía máy chủ (100% không lộ ra trình duyệt).
 *
 * Cấu hình trên Vercel Dashboard:
 *   Project -> Settings -> Environment Variables -> Thêm biến KHÔNG có tiền tố VITE_:
 *   GEMINI_API_KEYS = AIzaSyKey1,AIzaSyKey2,AQ...
 */

export const config = {
  runtime: 'edge',
};

const MODEL_ID_REGEX = /^gemini-[a-z0-9._-]+$/i;
const GOOGLE_AI_KEY_REGEX = /^(?:AIza|AQ)\S{10,}$/;

const getServerKeys = (): string[] => {
  const raw =
    typeof process !== 'undefined' && process.env
      ? process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || ''
      : '';
  if (!raw) return [];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of raw.split(/[\r\n,;\s]+/)) {
    const clean = part
      .trim()
      .replace(/^['"`]+|['"`]+$/g, '')
      .replace(/^(?:key|api[_-]?key)\s*[=:]\s*/i, '')
      .replace(/^['"`]+|['"`]+$/g, '')
      .replace(/\s+/g, '');
    if (GOOGLE_AI_KEY_REGEX.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      keys.push(clean);
    }
  }
  return keys;
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

export default async function handler(req: Request): Promise<Response> {
  const keys = getServerKeys();

  if (req.method === 'GET') {
    return jsonResponse({
      available: keys.length > 0,
      keyCount: keys.length,
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: { message: 'Method not allowed' } }, 405);
  }

  if (keys.length === 0) {
    return jsonResponse(
      { error: { code: 503, message: 'Server chưa cấu hình biến môi trường GEMINI_API_KEYS.' } },
      503
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: { code: 400, message: 'Invalid JSON body' } }, 400);
  }

  const model = String(payload?.model || '').trim();
  if (!MODEL_ID_REGEX.test(model)) {
    return jsonResponse({ error: { code: 400, message: 'Invalid model ID' } }, 400);
  }

  const stream = Boolean(payload?.stream);
  const googleBody: Record<string, unknown> = {
    contents: payload.contents,
  };

  if (payload.systemInstruction) {
    googleBody.systemInstruction =
      typeof payload.systemInstruction === 'string'
        ? { parts: [{ text: payload.systemInstruction }] }
        : payload.systemInstruction;
  }

  if (payload.generationConfig && typeof payload.generationConfig === 'object') {
    const {
      abortSignal: _abortSignal,
      httpOptions: _httpOptions,
      ...safeGenConfig
    } = payload.generationConfig as Record<string, unknown>;
    void _abortSignal;
    void _httpOptions;
    googleBody.generationConfig = safeGenConfig;
  }

  const endpoint = stream
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const startOffset = Math.floor(Math.random() * keys.length);
  const maxAttempts = keys.length;
  let lastStatus = 502;
  let lastErrorText = JSON.stringify({ error: { code: 502, message: 'Không thể kết nối Google AI.' } });

  const callUpstream = (key: string, bodyObj: Record<string, unknown>) =>
    fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify(bodyObj),
      signal: req.signal,
    });

  for (let i = 0; i < maxAttempts; i++) {
    if (req.signal?.aborted) {
      return jsonResponse({ error: { code: 499, message: 'Client aborted request' } }, 499);
    }

    const key = keys[(startOffset + i) % keys.length];
    try {
      let upstream = await callUpstream(key, googleBody);

      // Nếu lỗi 400 liên quan thinkingConfig -> thử gửi lại đúng key/model không kèm thinkingConfig
      if (
        upstream.status === 400 &&
        googleBody.generationConfig &&
        typeof googleBody.generationConfig === 'object' &&
        'thinkingConfig' in (googleBody.generationConfig as Record<string, unknown>)
      ) {
        const errPreview = await upstream.text();
        if (/thinking/i.test(errPreview)) {
          const { thinkingConfig: _omit, ...restGenConfig } =
            googleBody.generationConfig as Record<string, unknown>;
          void _omit;
          upstream = await callUpstream(key, {
            ...googleBody,
            generationConfig: restGenConfig,
          });
        } else {
          return new Response(errPreview, {
            status: 400,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        }
      }

      if (upstream.ok) {
        if (stream) {
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
            },
          });
        }
        const text = await upstream.text();
        return new Response(text, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      lastStatus = upstream.status;
      lastErrorText = await upstream.text();

      // 429 / 401 / 403 -> xoay sang key tiếp theo trong kho key server
      if (upstream.status === 429 || upstream.status === 401 || upstream.status === 403) {
        continue;
      }

      return new Response(lastErrorText, {
        status: lastStatus,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    } catch (err: unknown) {
      lastStatus = 502;
      const message = err instanceof Error ? err.message : 'Upstream fetch failed';
      lastErrorText = JSON.stringify({ error: { code: 502, message } });
    }
  }

  return new Response(lastErrorText, {
    status: lastStatus,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
