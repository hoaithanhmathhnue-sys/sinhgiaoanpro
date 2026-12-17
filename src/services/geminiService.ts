import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { LessonInfo, AiProvider, StandardStructure } from '../types';
import {
  LESSON_STRUCTURE_PROMPT,
  GEMINI_FALLBACK_MODELS,
  AGENT_PLATFORM_FALLBACK_MODELS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_AGENT_PLATFORM_MODEL,
  isGemini3Or4,
  supportsExplicitThinkingLevel,
} from '../utils/constants';
import { apiKeyManager } from './apiKeyManager';
import { formatAIContentForPrompt } from '../data/aiCompetencyDB';
import {
  LessonType,
  getStructurePromptForType,
  getTypeSpecificInstructions,
} from '../data/lessonTypeDB';
import {
  assessLessonQuality,
  buildLessonQualityRequirements,
  LessonQualityOptions,
  selectRelevantContext,
} from './lessonQuality';

/**
 * Client factory tập trung duy nhất cho mọi lệnh gọi AI (api.md mục III).
 * Nếu provider là 'agent-platform', bật cờ vertexai: true để SDK định tuyến sang aiplatform.googleapis.com.
 */
export const createGoogleAiClient = (
  apiKey: string,
  provider: AiProvider = 'gemini'
): GoogleGenAI => {
  if (provider === 'agent-platform') {
    return new GoogleGenAI({ vertexai: true, apiKey });
  }
  return new GoogleGenAI({ apiKey });
};

export const FALLBACK_MODELS = GEMINI_FALLBACK_MODELS;

export type ApiErrorType =
  | 'INVALID_API_KEY'
  | 'PERMISSION_DENIED'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMIT'
  | 'INVALID_ARGUMENT'
  | 'MODEL_OVERLOADED'
  | 'TRANSIENT_SERVER_ERROR'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export interface ServerProxyStatus {
  checked: boolean;
  available: boolean;
  keyCount: number;
}

let proxyStatus: ServerProxyStatus = { checked: false, available: false, keyCount: 0 };

/** Danh sách model đã trả 404 trong phiên hiện tại (bỏ qua ngay ở các lượt gọi sau) */
const sessionUnavailableModels = new Set<string>();

export const getServerProxyStatus = (): ServerProxyStatus => ({ ...proxyStatus });

export async function checkServerProxyAvailable(force = false): Promise<ServerProxyStatus> {
  if (proxyStatus.checked && !force) return { ...proxyStatus };
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    proxyStatus = { checked: true, available: false, keyCount: 0 };
    return { ...proxyStatus };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch('/api/gemini', {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as { available?: boolean; keyCount?: number };
        proxyStatus = {
          checked: true,
          available: Boolean(data?.available),
          keyCount: Number(data?.keyCount) || 0,
        };
      } else {
        proxyStatus = { checked: true, available: false, keyCount: 0 };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    proxyStatus = { checked: true, available: false, keyCount: 0 };
  }
  return { ...proxyStatus };
}

const getErrorStatus = (error: any): number | undefined => {
  const status = Number(
    error?.status ??
      error?.httpCode ??
      error?.code ??
      error?.error?.code ??
      error?.response?.status
  );
  return Number.isFinite(status) && status >= 100 && status < 600 ? status : undefined;
};

export const extractRetryDelaySeconds = (error: any): number | undefined => {
  let raw = '';
  try {
    raw = `${error?.message || ''} ${JSON.stringify(error || {})}`;
  } catch {
    raw = String(error?.message || error || '');
  }
  const m1 = raw.match(/retry\s+(?:in|after)\s+([\d.]+)\s*s/i);
  if (m1) return Math.ceil(Number(m1[1]));
  const m2 = raw.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  if (m2) return Math.ceil(Number(m2[1]));
  return undefined;
};

export const isRpdQuotaError = (error: any): boolean => {
  let raw = '';
  try {
    raw = `${error?.message || ''} ${JSON.stringify(error || {})}`.toLowerCase();
  } catch {
    raw = String(error?.message || error || '').toLowerCase();
  }
  if (
    raw.includes('perday') ||
    raw.includes('per_day') ||
    raw.includes('requests per day') ||
    raw.includes('daily') ||
    raw.includes('generate_content_free_tier_requests')
  ) {
    return true;
  }
  const retrySec = extractRetryDelaySeconds(error);
  if (retrySec !== undefined && retrySec > 120) return true;
  return false;
};

export const getOrderedModels = (
  selectedModel?: string,
  provider: AiProvider = 'gemini'
): string[] => {
  const preferred = selectedModel?.trim();
  const fallbackList =
    provider === 'agent-platform' ? AGENT_PLATFORM_FALLBACK_MODELS : GEMINI_FALLBACK_MODELS;

  return Array.from(
    new Set([
      ...(preferred ? [preferred] : []),
      ...fallbackList,
    ])
  ).filter((m) => !sessionUnavailableModels.has(`${provider}:${m}`));
};

export const shouldFallbackModel = (
  errorType: ApiErrorType,
  provider: AiProvider = 'gemini'
): boolean => {
  if (
    errorType === 'MODEL_OVERLOADED' ||
    errorType === 'TRANSIENT_SERVER_ERROR' ||
    errorType === 'NOT_FOUND' ||
    errorType === 'NETWORK_ERROR'
  ) {
    return true;
  }
  if (provider === 'agent-platform' && (errorType === 'PERMISSION_DENIED' || errorType === 'QUOTA_EXCEEDED' || errorType === 'RATE_LIMIT')) {
    return true;
  }
  return false;
};

export interface GeminiFallbackEvent {
  fromModel: string;
  toModel: string;
  errorType: ApiErrorType;
  provider: AiProvider;
}

export const parseApiError = (error: any): ApiErrorType => {
  const message = error?.message || error?.toString() || '';
  let serialized = '';
  try {
    serialized = JSON.stringify(error) || '';
  } catch {
    serialized = String(error || '');
  }
  const combined = `${message}\n${serialized}`;
  const lower = combined.toLowerCase();

  // Đọc status HTTP trước; chỉ dò "code": NNN trong JSON lỗi, KHÔNG dò số trần trong toàn văn
  const status = getErrorStatus(error);
  const codeMatch = combined.match(/got status:\s*(\d{3})/i) || combined.match(/"code"\s*:\s*(\d{3})/);
  const httpStatus = status ?? (codeMatch ? Number(codeMatch[1]) : undefined);
  const hasStatus = (code: number) => httpStatus === code;

  // 1. Key sai/hết hạn — kiểm tra trước 400 vì Google trả key sai dạng 400 + API_KEY_INVALID
  if (
    hasStatus(401) ||
    combined.includes('API_KEY_INVALID') ||
    combined.includes('API_KEY_EXPIRED') ||
    combined.includes('UNAUTHENTICATED') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('invalid api key')
  ) {
    return 'INVALID_API_KEY';
  }

  // 2. 429: quota/rate limit — không đánh dấu key invalid!
  if (
    hasStatus(429) ||
    combined.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    const isMinute =
      lower.includes('perminute') ||
      lower.includes('per_minute') ||
      lower.includes('requests per minute') ||
      lower.includes('rate limit') ||
      lower.includes('too many requests');
    return isMinute && !isRpdQuotaError(error) ? 'RATE_LIMIT' : 'QUOTA_EXCEEDED';
  }

  // 3. 403: thiếu quyền
  if (hasStatus(403) || combined.includes('PERMISSION_DENIED')) {
    return 'PERMISSION_DENIED';
  }

  // 4. Quá tải 503 -> chuyển model dự phòng, KHÔNG đánh dấu key lỗi
  if (
    hasStatus(503) ||
    combined.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('try again later') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('quá tải') ||
    lower.includes('tạm thời không khả dụng')
  ) {
    return 'MODEL_OVERLOADED';
  }

  // 5. Lỗi máy chủ tạm thời 500/502/504/DEADLINE_EXCEEDED -> chuyển model dự phòng
  if (
    hasStatus(500) ||
    hasStatus(502) ||
    hasStatus(504) ||
    (httpStatus !== undefined && httpStatus >= 500 && httpStatus < 600) ||
    combined.includes('DEADLINE_EXCEEDED') ||
    lower.includes('bad gateway') ||
    lower.includes('gateway timeout') ||
    lower.includes('timeout')
  ) {
    return 'TRANSIENT_SERVER_ERROR';
  }

  // 6. Model không còn khả dụng 404
  if (
    hasStatus(404) ||
    combined.includes('NOT_FOUND') ||
    lower.includes('is not found') ||
    lower.includes('not supported for generatecontent')
  ) {
    return 'NOT_FOUND';
  }

  // 7. Tham số sai 400
  if (hasStatus(400) || combined.includes('INVALID_ARGUMENT')) {
    return 'INVALID_ARGUMENT';
  }

  // 8. Lỗi mạng tạm thời -> chuyển model dự phòng
  if (
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('networkerror') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout')
  ) {
    return 'NETWORK_ERROR';
  }

  return 'UNKNOWN';
};

/**
 * Kiểm tra nhanh 1 API Key trong cửa sổ Cài đặt (không ảnh hưởng trạng thái các key khác).
 */
export async function testSingleApiKey(
  apiKey: string,
  provider: AiProvider = 'gemini',
  preferredModel?: string
): Promise<{ ok: boolean; message: string; errorType?: ApiErrorType; modelUsed?: string }> {
  const model =
    preferredModel ||
    (provider === 'agent-platform' ? DEFAULT_AGENT_PLATFORM_MODEL : DEFAULT_GEMINI_MODEL);
  try {
    const ai = createGoogleAiClient(apiKey, provider);
    const config: Record<string, any> = {
      maxOutputTokens: 16,
      ...(provider === 'gemini' && supportsExplicitThinkingLevel(model)
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    };

    try {
      await ai.models.generateContent({
        model,
        contents: [{ parts: [{ text: 'Trả lời đúng 1 chữ: OK' }] }],
        config,
      });
    } catch (firstErr) {
      if (config.thinkingConfig && parseApiError(firstErr) === 'INVALID_ARGUMENT') {
        const { thinkingConfig: _omit, ...rest } = config;
        void _omit;
        await ai.models.generateContent({
          model,
          contents: [{ parts: [{ text: 'Trả lời đúng 1 chữ: OK' }] }],
          config: rest,
        });
      } else {
        throw firstErr;
      }
    }

    if (provider === 'gemini') {
      apiKeyManager.markKeySuccess(apiKey, model);
    }
    return { ok: true, message: `Key hoạt động tốt (${model}).`, modelUsed: model };
  } catch (err: any) {
    const errorType = parseApiError(err);
    if (errorType === 'INVALID_API_KEY') {
      if (provider === 'gemini') apiKeyManager.markKeyInvalid(apiKey, 'API Key không hợp lệ');
      return { ok: false, errorType, message: 'API Key không hợp lệ hoặc đã hết hạn.' };
    }
    if (errorType === 'PERMISSION_DENIED') {
      if (provider === 'gemini') apiKeyManager.markKeyInvalid(apiKey, 'Không có quyền gọi Gemini API');
      return {
        ok: false,
        errorType,
        message:
          provider === 'agent-platform'
            ? 'Key chưa có quyền dùng Agent Platform API hoặc model này.'
            : 'Key không có quyền truy cập Gemini API.',
      };
    }
    if (errorType === 'QUOTA_EXCEEDED' || errorType === 'RATE_LIMIT') {
      return {
        ok: true,
        errorType,
        message: `Key hợp lệ nhưng model ${model} đang tạm chạm giới hạn 429 (sẽ tự xoay key/model khi chạy).`,
        modelUsed: model,
      };
    }
    if (errorType === 'MODEL_OVERLOADED' || errorType === 'TRANSIENT_SERVER_ERROR') {
      return {
        ok: true,
        errorType,
        message: `Key hợp lệ nhưng máy chủ ${model} đang quá tải tạm thời (503).`,
        modelUsed: model,
      };
    }
    return {
      ok: false,
      errorType,
      message: err?.message || 'Không thể kiểm tra API Key lúc này.',
    };
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class GeminiService {
  private apiKey: string;
  private provider: AiProvider;
  private modelName: string;
  private onFallback?: (event: GeminiFallbackEvent) => void;
  private onFallbackNotice?: (notice: string | null) => void;

  constructor(
    apiKey: string,
    provider: AiProvider = 'gemini',
    model: string = provider === 'agent-platform'
      ? DEFAULT_AGENT_PLATFORM_MODEL
      : DEFAULT_GEMINI_MODEL,
    onFallback?: (event: GeminiFallbackEvent) => void,
    onFallbackNotice?: (notice: string | null) => void
  ) {
    this.apiKey = (apiKey || '').trim();
    this.provider = provider;
    this.modelName = model;
    this.onFallback = onFallback;
    this.onFallbackNotice = onFallbackNotice;
  }

  /**
   * Gọi trực tiếp 1 request qua SDK @google/genai, có tự thử lại bỏ thinkingConfig nếu gặp 400.
   */
  private async invokeSdkOnce(
    apiKey: string,
    model: string,
    request: { contents: any; config?: Record<string, any> }
  ): Promise<{ text: string; model: string }> {
    const ai = createGoogleAiClient(apiKey, this.provider);
    try {
      const response = await ai.models.generateContent({
        model,
        contents: request.contents,
        ...(request.config ? { config: request.config } : {}),
      });
      return { text: response.text || '', model };
    } catch (err) {
      if (request.config?.thinkingConfig && parseApiError(err) === 'INVALID_ARGUMENT') {
        const { thinkingConfig: _omit, ...configWithoutThinking } = request.config;
        void _omit;
        const retry = await ai.models.generateContent({
          model,
          contents: request.contents,
          config: configWithoutThinking,
        });
        return { text: retry.text || '', model };
      }
      throw err;
    }
  }

  /**
   * Gọi qua Server Proxy ngầm `/api/gemini` (Tầng 3 — chỉ cho Gemini API, key thật nằm trên server Vercel).
   */
  private async invokeServerProxyOnce(
    model: string,
    request: { contents: any; config?: Record<string, any> }
  ): Promise<{ text: string; model: string }> {
    const generationConfig: Record<string, any> = request.config ? { ...request.config } : {};
    const systemInstruction = generationConfig.systemInstruction;
    delete generationConfig.systemInstruction;

    // Quy đổi enum ThinkingLevel sang chuỗi đúng chuẩn REST API
    if (generationConfig.thinkingConfig?.thinkingLevel) {
      generationConfig.thinkingConfig = {
        ...generationConfig.thinkingConfig,
        thinkingLevel: String(generationConfig.thinkingConfig.thinkingLevel),
      };
    }

    const res = await fetch('/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        contents: request.contents,
        ...(systemInstruction ? { systemInstruction } : {}),
        generationConfig,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      const err = new Error(`got status: ${res.status} ${errText.slice(0, 300)}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.filter((p) => p && typeof p.text === 'string' && !p.thought)
        .map((p) => p.text || '')
        .join('') || '';
    return { text, model };
  }

  /**
   * Thử gọi Server Proxy duyệt chuỗi model Free Tier.
   */
  private async runThroughServerProxy(
    modelsToTry: string[],
    buildRequest: (modelName: string) => { contents: any; config?: Record<string, any> }
  ): Promise<{ text: string; model: string }> {
    let lastErr: any;
    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i];
      try {
        const result = await this.invokeServerProxyOnce(model, buildRequest(model));
        this.onFallbackNotice?.(null);
        return result;
      } catch (err: any) {
        lastErr = err;
        const errType = parseApiError(err);
        if (errType === 'NOT_FOUND') {
          sessionUnavailableModels.add(`gemini:${model}`);
        }
        const nextModel = modelsToTry[i + 1];
        if (
          nextModel &&
          (errType === 'MODEL_OVERLOADED' ||
            errType === 'TRANSIENT_SERVER_ERROR' ||
            errType === 'NETWORK_ERROR' ||
            errType === 'NOT_FOUND' ||
            errType === 'QUOTA_EXCEEDED' ||
            errType === 'RATE_LIMIT')
        ) {
          this.onFallback?.({
            fromModel: model,
            toModel: nextModel,
            errorType: errType,
            provider: 'gemini',
          });
          this.onFallbackNotice?.(
            `Model ${model} trên máy chủ đang bận/tạm hết hạn mức, đang chuyển sang ${nextModel}...`
          );
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error('Kho API Key máy chủ hiện không khả dụng.');
  }

  /**
   * Điểm gọi AI tập trung duy nhất (api.md mục II):
   * - Giữ chất lượng cao nhất: thử lần lượt TẤT CẢ key sẵn sàng trên model ưu tiên (không giới hạn 3 lần).
   * - Tầng 1: Xoay key khi gặp 429 / 401 / 403 (với 429 cooldown thông minh theo cặp (key, model), không đánh dấu key invalid).
   * - Tầng 2: Hết key trên model hiện tại hoặc gặp 503/500/502/504/404/network -> chuyển sang model Free Tier tiếp theo.
   * - Tầng 3: Fallback sang Server Proxy ngầm `/api/gemini` nếu máy chủ có cấu hình `GEMINI_API_KEYS`.
   * - Tầng 4: Nếu toàn bộ chạm giới hạn RPM ngắn (<= 35s) -> đếm ngược chờ ngắn rồi thử lại 1 lượt.
   * - Luôn xóa `fallbackNotice` (`onFallbackNotice(null)`) ngay khi thành công!
   */
  private async generateTextWithFallback(
    buildRequest: (modelName: string) => { contents: any; config?: Record<string, any> },
    preferredModel: string = this.modelName
  ): Promise<{ text: string; model: string }> {
    const modelsToTry = getOrderedModels(preferredModel, this.provider);
    if (modelsToTry.length === 0) {
      throw new Error('Không còn model AI nào khả dụng. Vui lòng làm mới trang hoặc chọn model khác.');
    }

    // Luồng riêng cho Agent Platform API
    if (this.provider === 'agent-platform') {
      const key = this.apiKey || apiKeyManager.getActiveKey('agent-platform');
      if (!key) {
        throw new Error('Vui lòng nhập Agent Platform API Key trong phần Cài đặt.');
      }

      let lastErr: any;
      for (let idx = 0; idx < modelsToTry.length; idx++) {
        const model = modelsToTry[idx];
        try {
          const result = await this.invokeSdkOnce(key, model, buildRequest(model));
          this.onFallbackNotice?.(null);
          return result;
        } catch (err: any) {
          lastErr = err;
          const errorType = parseApiError(err);
          if (errorType === 'NOT_FOUND') {
            sessionUnavailableModels.add(`agent-platform:${model}`);
          }
          if (!shouldFallbackModel(errorType, 'agent-platform')) {
            throw new Error(this.formatError(err));
          }
          const nextModel = modelsToTry[idx + 1];
          if (nextModel) {
            this.onFallback?.({
              fromModel: model,
              toModel: nextModel,
              errorType,
              provider: 'agent-platform',
            });
            this.onFallbackNotice?.(
              `Model ${model} (Agent Platform) gặp sự cố tạm thời, đang chuyển sang ${nextModel}...`
            );
          }
        }
      }
      throw new Error(this.formatError(lastErr));
    }

    // Luồng chính cho Gemini API (4 tầng chống 429 & 503)
    const runGeminiPass = async (): Promise<{
      result?: { text: string; model: string };
      lastError?: any;
      shortestRpmWaitSec?: number;
    }> => {
      let lastError: any;
      let shortestRpmWaitSec: number | undefined;
      const hasManagerKeys = apiKeyManager.hasKeyForProvider('gemini');

      for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
        const model = modelsToTry[mIdx];
        if (sessionUnavailableModels.has(`gemini:${model}`)) continue;

        let keyCandidates = apiKeyManager.getAvailableKeysForModel(model);
        // Nếu người dùng truyền trực tiếp 1 key vào constructor mà chưa có trong apiKeyManager
        if (keyCandidates.length === 0 && !hasManagerKeys && this.apiKey) {
          keyCandidates = [
            {
              id: 'direct',
              key: this.apiKey,
              name: 'Key hiện tại',
              source: 'user',
              isHidden: false,
            },
          ];
        }

        if (keyCandidates.length === 0) {
          // Toàn bộ key đang cooldown trên model này -> chuyển sang model Free Tier tiếp theo (Tầng 2)
          const nextModel = modelsToTry[mIdx + 1];
          if (nextModel) {
            this.onFallbackNotice?.(
              `Các API key đang tạm nghỉ trên ${model}, tự động chuyển sang ${nextModel}...`
            );
          }
          continue;
        }

        for (let kIdx = 0; kIdx < keyCandidates.length; kIdx++) {
          const candidate = keyCandidates[kIdx];
          try {
            const result = await this.invokeSdkOnce(candidate.key, model, buildRequest(model));
            apiKeyManager.markKeySuccess(candidate.key, model);
            this.onFallbackNotice?.(null);
            if (mIdx > 0 || kIdx > 0) {
              console.info(`[gemini] Thành công với ${candidate.name} trên model ${model}.`);
            }
            return { result };
          } catch (err: any) {
            lastError = err;
            const errorType = parseApiError(err);

            // 503 / 500 / 502 / 504 / NETWORK_ERROR -> KHÔNG đánh dấu key lỗi/cooldown; đổi model ngay
            if (
              errorType === 'MODEL_OVERLOADED' ||
              errorType === 'TRANSIENT_SERVER_ERROR' ||
              errorType === 'NETWORK_ERROR'
            ) {
              const nextModel = modelsToTry[mIdx + 1];
              if (nextModel) {
                this.onFallback?.({
                  fromModel: model,
                  toModel: nextModel,
                  errorType,
                  provider: 'gemini',
                });
                this.onFallbackNotice?.(
                  `Model ${model} đang quá tải hoặc tạm lỗi mạng, tự động chuyển sang ${nextModel}...`
                );
              }
              break; // sang model tiếp theo
            }

            // 404 -> bỏ qua model trong phiên hiện tại, sang model tiếp theo
            if (errorType === 'NOT_FOUND') {
              sessionUnavailableModels.add(`gemini:${model}`);
              const nextModel = modelsToTry[mIdx + 1];
              if (nextModel) {
                this.onFallback?.({
                  fromModel: model,
                  toModel: nextModel,
                  errorType,
                  provider: 'gemini',
                });
                this.onFallbackNotice?.(
                  `Model ${model} không còn khả dụng, tự động chuyển sang ${nextModel}...`
                );
              }
              break;
            }

            // 401 / 403 -> đánh dấu key error, tự động xoay sang key kế tiếp trên cùng model
            if (errorType === 'INVALID_API_KEY' || errorType === 'PERMISSION_DENIED') {
              const label =
                errorType === 'INVALID_API_KEY'
                  ? 'API Key không hợp lệ hoặc đã hết hạn'
                  : 'API Key thiếu quyền gọi Gemini API';
              apiKeyManager.markKeyInvalid(candidate.key, label);
              const nextKey = keyCandidates[kIdx + 1];
              if (nextKey) {
                this.onFallbackNotice?.(
                  `${candidate.name} không hợp lệ, tự động xoay sang ${nextKey.name}...`
                );
                continue;
              }
              break;
            }

            // 429 / RATE_LIMIT / QUOTA_EXCEEDED -> cooldown cặp (key, model), KHÔNG đánh dấu key invalid!
            if (errorType === 'QUOTA_EXCEEDED' || errorType === 'RATE_LIMIT') {
              const retrySec = extractRetryDelaySeconds(err);
              const rpd = isRpdQuotaError(err);
              apiKeyManager.markKeyModelRateLimited(candidate.key, model, {
                isRpd: rpd,
                retryAfterSec: retrySec,
              });
              if (!rpd) {
                const candidateWait = retrySec ?? 30;
                if (shortestRpmWaitSec === undefined || candidateWait < shortestRpmWaitSec) {
                  shortestRpmWaitSec = candidateWait;
                }
              }

              // Tầng 1: xoay sang key kế tiếp trên cùng model
              const nextKey = keyCandidates[kIdx + 1];
              if (nextKey) {
                this.onFallbackNotice?.(
                  `${candidate.name} tạm chạm giới hạn trên ${model}, đang xoay sang ${nextKey.name}...`
                );
                continue;
              }

              // Tầng 2: hết key trên model này -> chuyển sang model Free Tier tiếp theo
              const nextModel = modelsToTry[mIdx + 1];
              if (nextModel) {
                this.onFallback?.({
                  fromModel: model,
                  toModel: nextModel,
                  errorType,
                  provider: 'gemini',
                });
                this.onFallbackNotice?.(
                  `Hết lượt trên ${model}, tự động chuyển sang ${nextModel} (hạn mức riêng)...`
                );
              }
              break;
            }

            // 400 (không liên quan thinkingConfig) hoặc lỗi không xác định -> dừng ngay
            throw new Error(this.formatError(err));
          }
        }
      }

      return { lastError, shortestRpmWaitSec };
    };

    const firstPass = await runGeminiPass();
    if (firstPass.result) {
      return firstPass.result;
    }

    // Tầng 3: Fallback sang Server Proxy ngầm (/api/gemini) nếu máy chủ có cấu hình GEMINI_API_KEYS
    if (!proxyStatus.checked) {
      await checkServerProxyAvailable();
    }
    if (proxyStatus.available) {
      try {
        this.onFallbackNotice?.(
          'Đang tự động chuyển sang kho API Key dự phòng trên máy chủ để tiếp tục...'
        );
        return await this.runThroughServerProxy(modelsToTry, buildRequest);
      } catch (proxyErr: any) {
        firstPass.lastError = proxyErr;
      }
    }

    // Tầng 4: Nếu là lỗi RPM ngắn (<= 35s), chờ ngắn có đếm ngược rồi thử lại 1 lượt
    const lastErrType = firstPass.lastError ? parseApiError(firstPass.lastError) : 'UNKNOWN';
    const soonestMs = apiKeyManager.getSoonestCooldownMs(modelsToTry);
    const soonestSec = soonestMs !== null ? Math.ceil(soonestMs / 1000) : undefined;
    const waitSec =
      firstPass.shortestRpmWaitSec !== undefined && firstPass.shortestRpmWaitSec <= 35
        ? firstPass.shortestRpmWaitSec
        : soonestSec !== undefined && soonestSec <= 35
          ? soonestSec
          : undefined;

    if (
      (lastErrType === 'RATE_LIMIT' || lastErrType === 'QUOTA_EXCEEDED') &&
      waitSec !== undefined &&
      waitSec > 0 &&
      waitSec <= 35
    ) {
      for (let remaining = waitSec; remaining > 0; remaining--) {
        this.onFallbackNotice?.(
          `Đang chạm giới hạn tốc độ theo phút (RPM). Tự động thử lại sau ${remaining} giây...`
        );
        await sleep(1000);
      }
      this.onFallbackNotice?.('Đang thử kết nối lại sau thời gian nghỉ ngắn...');
      const retryPass = await runGeminiPass();
      if (retryPass.result) {
        return retryPass.result;
      }
      if (retryPass.lastError) {
        firstPass.lastError = retryPass.lastError;
      }
    }

    this.onFallbackNotice?.(null);
    if (!apiKeyManager.hasKeyForProvider('gemini') && !this.apiKey && !proxyStatus.available) {
      throw new Error('Vui lòng nhập ít nhất 1 Gemini API Key trong phần Cài đặt trước khi sử dụng.');
    }
    throw new Error(this.formatError(firstPass.lastError));
  }

  /**
   * Format thông báo lỗi thân thiện bằng tiếng Việt.
   */
  private formatError(err: any): string {
    const errorType = parseApiError(err);
    const message = err?.message || err?.toString() || '';

    if (errorType === 'INVALID_API_KEY') {
      return 'API Key không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại hoặc thêm key mới trong phần Cài đặt.';
    }

    if (errorType === 'PERMISSION_DENIED') {
      if (this.provider === 'agent-platform') {
        return 'API Key chưa được cấp quyền truy cập Agent Platform API hoặc model này. Vui lòng kiểm tra lại API restrictions, billing và quyền dự án trong Google Cloud Console.';
      }
      return 'API Key không có quyền truy cập Gemini API. Hãy tạo API Key mới tại Google AI Studio.';
    }

    if (errorType === 'QUOTA_EXCEEDED' || errorType === 'RATE_LIMIT') {
      return 'Tất cả API Key và model miễn phí dự phòng đều tạm chạm giới hạn quota (429). Vui lòng thêm 2-3 API Key từ Gmail khác trong Cài đặt hoặc chờ 1 phút rồi thử lại.';
    }

    if (errorType === 'INVALID_ARGUMENT') {
      return 'Yêu cầu gửi tới AI không hợp lệ. Vui lòng kiểm tra nội dung đầu vào hoặc cấu hình model.';
    }

    if (errorType === 'MODEL_OVERLOADED' || errorType === 'TRANSIENT_SERVER_ERROR') {
      return 'Các model AI đang quá tải hoặc máy chủ tạm thời không phản hồi. Ứng dụng đã thử toàn bộ chuỗi model dự phòng; vui lòng thử lại sau ít giây.';
    }

    if (errorType === 'NOT_FOUND') {
      return 'Không có model AI nào trong chuỗi dự phòng còn khả dụng. Vui lòng chọn model khác hoặc kiểm tra lại Cài đặt.';
    }

    if (errorType === 'NETWORK_ERROR') {
      return 'Không kết nối được tới máy chủ AI (lỗi mạng). Vui lòng kiểm tra kết nối Internet rồi thử lại.';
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
        inlineData: { data: imageData.base64, mimeType: imageData.mimeType },
      });
    }
    return parts;
  }

  /**
   * Cấu hình sinh theo chuẩn api.md mục IV:
   * - Kiểm tra bằng regex `/^gemini-[34]/` (hỗ trợ đầy đủ cả Gemini 4 và Gemini 3).
   * - TUYỆT ĐỐI KHÔNG gửi `temperature`, `topP`, `topK`, `thinkingBudget`, `cached_content` cho Gemini 3 & Gemini 4.
   * - `gemini-3.5-flash-lite` và `gemini-3.1-flash-lite`: để mặc định (không truyền `thinkingLevel`) để đạt tốc độ cao nhất.
   * - `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3-flash-preview` qua Gemini API:
   *   tác vụ chính dùng `ThinkingLevel.MEDIUM`, tác vụ phụ trợ dùng `ThinkingLevel.LOW`.
   * - Agent Platform API: không gửi `thinkingConfig`.
   */
  private buildConfig(
    modelName: string,
    base: Record<string, any>,
    thinkingLevel: ThinkingLevel = ThinkingLevel.MEDIUM
  ) {
    const cleanedBase: Record<string, any> = { ...base };
    if (isGemini3Or4(modelName)) {
      delete cleanedBase.temperature;
      delete cleanedBase.topP;
      delete cleanedBase.topK;
      delete cleanedBase.thinkingBudget;
      delete cleanedBase.cachedContent;
      delete cleanedBase.cached_content;
    }

    return {
      ...cleanedBase,
      ...(this.provider === 'gemini' && supportsExplicitThinkingLevel(modelName)
        ? { thinkingConfig: { thinkingLevel } }
        : {}),
    };
  }

  private getLessonGenerationConfig(modelName: string) {
    return this.buildConfig(modelName, { maxOutputTokens: 65536 }, ThinkingLevel.MEDIUM);
  }

  /**
   * Analyze sample lesson plan — supports text or image input
   */
  async analyzeSample(
    sampleText: string,
    imageData?: { base64: string; mimeType: string }
  ): Promise<string> {
    const prompt = `Bạn là chuyên gia phân tích mẫu kế hoạch bài dạy. Hãy lập HỒ SƠ CẤU TRÚC của mẫu dưới đây để một AI khác có thể điền nội dung mới mà vẫn giữ đúng hình thức.

PHẢI TRÍCH XUẤT ĐẦY ĐỦ:
1. Header: số cột/hàng, nhãn trường, tổ, giáo viên, ngày, tiết, lớp.
2. Thứ tự chính xác của mọi phần và tiểu mục (I, II, III; Hoạt động 1; 2.1, 2.2, 2.3; 3.1, 3.2...). Không được gộp hoặc bỏ tiểu hoạt động.
3. Với mỗi hoạt động, liệt kê đủ các ô/mục (Cấu trúc 1: a) Mục tiêu, b) Nội dung, c) Sản phẩm, d) Tổ chức thực hiện; hoặc Cấu trúc 2: a) Mục tiêu, b) Tổ chức thực hiện) và số bước bên trong.
4. Bảng, bullet, căn lề, in đậm/in nghiêng và quy tắc đặt tiêu đề.
5. Các vị trí là chỗ trống/dòng chấm cần được điền bằng nội dung thật.

CHỈ mô tả cấu trúc và các vị trí cần điền; không đánh giá độ dài, không sao chép nội dung bài học cũ, không đề nghị làm giáo án ngắn. Nếu mẫu sơ lược thì vẫn phải giữ đủ slot nhưng ghi rõ rằng từng slot cần nội dung cụ thể.
${sampleText ? `\nNỘI DUNG FILE MẪU:\n${sampleText}` : '\nPhân tích từ ảnh giáo án đính kèm.'}`;

    const response = await this.generateTextWithFallback((model) => ({
      contents: [{ parts: this.buildParts(prompt, imageData) }],
      config: this.buildConfig(model, { maxOutputTokens: 8192 }, ThinkingLevel.LOW),
    }));

    return response.text;
  }

  /**
   * Extract schedule from plan file — supports text or image input
   */
  async extractSchedule(
    scheduleText: string,
    imageData?: { base64: string; mimeType: string }
  ): Promise<LessonInfo[]> {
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

    const response = await this.generateTextWithFallback((model) => ({
      contents: [{ parts: this.buildParts(prompt, imageData) }],
      config: this.buildConfig(
        model,
        { maxOutputTokens: 16384, responseMimeType: 'application/json' },
        ThinkingLevel.LOW
      ),
    }));

    const resultText = response.text || '[]';

    try {
      const cleaned = this.stripCodeFences(resultText);
      const parsed = JSON.parse(cleaned);

      if (!Array.isArray(parsed)) {
        console.error('Schedule response is not an array:', parsed);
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
      console.error('Failed to parse schedule JSON:', e, 'Raw:', resultText);
      return [];
    }
  }

  /**
   * Generate a full lesson plan
   */
  async generateLesson(
    lesson: LessonInfo,
    structure: string,
    schoolInfo: {
      school: string;
      dept: string;
      teacher: string;
      year: string;
      level?: string;
      classLevel?: string;
      subjectName?: string;
      enableAiCompetency?: boolean;
      enableDigitalCompetency?: boolean;
      enableForeignLanguage?: boolean;
      enableDisabilityCompetency?: boolean;
      lessonType?: LessonType;
      standardStructure?: StandardStructure;
    },
    referenceText?: string,
    textbookText?: string,
    teachingMethodsPrompt?: string,
    competenciesPrompt?: string,
    teacherIdeasPrompt?: string
  ): Promise<string> {
    const subjectLabel = schoolInfo.subjectName || 'môn học';

    // Detect "SOẠN THEO BÀI | THỜI LƯỢNG: X tiết" from ghi_chu
    const thoiLuongMatch = lesson.ghi_chu?.match(/THỜI LƯỢNG:\s*(\d+)\s*tiết/i);
    const isSoanTheoBai = lesson.ghi_chu?.includes('SOẠN THEO BÀI');
    const thoiLuong = thoiLuongMatch ? parseInt(thoiLuongMatch[1], 10) : 1;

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

    // Chọn cấu trúc chuẩn theo loại giáo án và cấu trúc 5512 (Cấu trúc 1 hoặc Cấu trúc 2)
    const currentLessonType = schoolInfo.lessonType || 'standard';
    const currentStandardStructure = schoolInfo.standardStructure || 'structure1';
    const isStructure2 = currentLessonType === 'standard' && currentStandardStructure === 'structure2';
    const typeStructure = getStructurePromptForType(currentLessonType, currentStandardStructure);
    const typeInstructions = getTypeSpecificInstructions(currentLessonType, currentStandardStructure);
    const analyzedSampleStructure = structure?.trim() || '';

    const defaultStandardPrompt =
      currentStandardStructure === 'structure2' ? typeStructure : LESSON_STRUCTURE_PROMPT;
    const structureToUse =
      currentLessonType === 'standard'
        ? analyzedSampleStructure || defaultStandardPrompt
        : typeStructure || LESSON_STRUCTURE_PROMPT;
    const sampleFormattingGuide =
      currentLessonType !== 'standard' && analyzedSampleStructure
        ? `\nHƯỚNG DẪN HÌNH THỨC TỪ FILE MẪU (chỉ áp dụng bảng, header, font, cách đánh mục; không được làm mất các phần bắt buộc của loại ${currentLessonType.toUpperCase()}):\n${analyzedSampleStructure}`
        : '';

    const relevantTextbook = selectRelevantContext(textbookText || '', lesson.noi_dung, 24000);
    const relevantReference = selectRelevantContext(referenceText || '', lesson.noi_dung, 14000);
    const relevantTeacherIdeas = selectRelevantContext(
      teacherIdeasPrompt || '',
      lesson.noi_dung,
      18000
    );
    const qualityOptions: LessonQualityOptions = {
      subjectName: subjectLabel,
      durationPeriods: thoiLuong,
      lessonType: currentLessonType,
      standardStructure: currentStandardStructure,
      hasTextbook: Boolean(relevantTextbook),
    };
    const qualityRequirements = buildLessonQualityRequirements(qualityOptions);

    const activityStructureRule = isStructure2
      ? `- Mỗi hoạt động/tiểu hoạt động CHỈ có đúng 2 mục: a) Mục tiêu và b) Tổ chức thực hiện (đủ 4 bước: Bước 1: Chuyển giao nhiệm vụ, Bước 2: Thực hiện nhiệm vụ kèm ĐẦY ĐỦ sản phẩm/đáp án/lời giải chi tiết, Bước 3: Báo cáo, thảo luận, Bước 4: Kết luận, nhận định). TUYỆT ĐỐI KHÔNG tách riêng mục Nội dung và Sản phẩm.`
      : `- Mỗi hoạt động/tiểu hoạt động có đủ 4 mục: a) Mục tiêu, b) Nội dung, c) Sản phẩm, d) Tổ chức thực hiện
- Mục d) Tổ chức thực hiện luôn có đủ 4 bước: Bước 1, Bước 2, Bước 3, Bước 4`;

    const prompt = `${lessonHeader}
${typeInstructions}

ĐÂY LÀ CẤU TRÚC HÌNH THỨC CÓ THẨM QUYỀN. Tuân thủ CHÍNH XÁC thứ tự, tên mục và số tiểu hoạt động; điền nội dung thật vào mọi slot:
${structureToUse}
${sampleFormattingGuide}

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
${activityStructureRule}
- Nội dung bài tập chi tiết, cụ thể, phù hợp NỘI DUNG TIẾT DẠY và ĐẶC THÙ MÔN ${subjectLabel.toUpperCase()}
- Phần Hướng dẫn về nhà: 5-7 gạch đầu dòng
- Ngôn ngữ: Tiếng Việt chuẩn giáo dục, đúng chính tả, không viết hoa tùy tiện danh từ chung giữa câu
- Dùng markdown formatting sạch: # / ## / ### cho tiêu đề, **bold** cho nhấn mạnh, - cho gạch đầu dòng, | | cho bảng chuẩn Markdown (luôn có hàng phân cách |---|---|)
- TUYỆT ĐỐI KHÔNG dùng HTML tags (<p>, <b>, <font>, <table>, <tr>, <td>...), KHÔNG chèn dòng trang trí ASCII (═══, ━━━, ───), KHÔNG chèn emoji (✅, 🎯, 📌, 🔥...), KHÔNG bọc toàn bộ giáo án trong khối mã \`\`\`markdown.
- TUYỆT ĐỐI KHÔNG in mã nội bộ, mã trích dẫn hệ thống vào giáo án. Cấm các mã dạng: THPT_NL_CHUNG_xx, THPT_PC_xx, THCS_NL_xx, TH_PC_xx, [A1], [C2], (Theo QĐ 2422/QĐ-BGDĐT), YCCD, v.v. Chỉ viết NỘI DUNG bằng ngôn ngữ tự nhiên.
- TUYỆT ĐỐI KHÔNG dùng dấu gạch ngang "------" hay "--------" làm nội dung ô bảng hoặc placeholder. Nếu ô bảng chưa có dữ liệu, viết nội dung mẫu cụ thể hoặc để trống.
- Các công thức toán học, vật lý, hóa học PHẢI viết bằng cú pháp LaTeX chuẩn:
  + Công thức inline (trong dòng văn bản): dùng $...$ ví dụ: $\\frac{1}{2}mv^2$, $\\sqrt{x^2+y^2}$, $a^2 + b^2 = c^2$
  + Công thức hiển thị riêng dòng: dùng $$...$$ ví dụ: $$F = ma$$, $$E = mc^2$$
  + Dùng \\frac{}{} cho phân số, \\sqrt{} cho căn, ^{} cho mũ, _{} cho chỉ số, \\alpha \\beta \\pi cho ký hiệu Hy Lạp
  + KHÔNG viết công thức dạng text thô (ví dụ: KHÔNG viết "x^2" mà phải viết "$x^{2}$")
- Năng lực đặc thù phải PHÙ HỢP với môn ${subjectLabel} (KHÔNG dùng năng lực của môn khác)
${qualityRequirements}
${schoolInfo.enableAiCompetency ? (() => {
  const gradeMatch = (schoolInfo.classLevel || '').match(/(\d+)/);
  const grade = gradeMatch ? parseInt(gradeMatch[1], 10) : 0;
  const aiFrameworkData = grade > 0 ? formatAIContentForPrompt(grade, subjectLabel) : '';
  return `
NĂNG LỰC TRÍ TUỆ NHÂN TẠO (AI) - TÍCH HỢP VÀO GIÁO ÁN (Theo QĐ 2422/QĐ-BGDĐT):

${aiFrameworkData}

CÁCH TÍCH HỢP NĂNG LỰC AI VÀO GIÁO ÁN:
1. PHẦN I. MỤC TIÊU (Năng lực AI NGAY SAU Năng lực số):
- Trong phần I. MỤC TIÊU, SAU mục Năng lực số (nếu có), thêm:
  - Năng lực trí tuệ nhân tạo (AI):
    + Nội dung năng lực AI cụ thể cho lớp ${grade > 0 ? grade : schoolInfo.classLevel || ''} (viết bằng ngôn ngữ tự nhiên, không in mã ngoặc vuông [A1], [C2]).
2. CÁC HOẠT ĐỘNG DẠY HỌC (PHÂN BỔ ĐỀU):
- Năng lực số và Năng lực AI nên được phân bổ vào CÁC HOẠT ĐỘNG KHÁC NHAU (ví dụ: Năng lực số ở Hoạt động 2, Năng lực AI ở Hoạt động 3 hoặc 4).
- Chỉ tích hợp 2-3 nội dung AI phù hợp nhất, khả thi trong điều kiện trường học Việt Nam.
- Hướng dẫn HS sử dụng AI có trách nhiệm, biết phản biện kết quả AI và tuân thủ đạo đức học tập.`;
})() : ''}
${schoolInfo.enableDigitalCompetency ? (() => {
  const gradeMatch2 = (schoolInfo.classLevel || '').match(/(\d+)/);
  const grade2 = gradeMatch2 ? parseInt(gradeMatch2[1], 10) : 0;
  let bacNLS = 'CB1';
  if (grade2 >= 1 && grade2 <= 3) bacNLS = 'Cơ bản 1 (CB1)';
  else if (grade2 >= 4 && grade2 <= 5) bacNLS = 'Cơ bản 2 (CB2)';
  else if (grade2 >= 6 && grade2 <= 7) bacNLS = 'Trung cấp 1 (TC1)';
  else if (grade2 >= 8 && grade2 <= 9) bacNLS = 'Trung cấp 2 (TC2)';
  else if (grade2 >= 10 && grade2 <= 11) bacNLS = 'Nâng cao 1 (NC1)';
  else if (grade2 >= 12) bacNLS = 'Nâng cao 2 (NC2)';
  return `
NĂNG LỰC SỐ - TÍCH HỢP VÀO GIÁO ÁN (Theo TT 02/2025/TT-BGDĐT):
- Bậc thành thạo áp dụng: ${bacNLS} (Lớp ${grade2 > 0 ? grade2 : schoolInfo.classLevel || ''})
- 6 miền năng lực số: Khai thác thông tin và dữ liệu; Giao tiếp và hợp tác trong môi trường số; Sáng tạo nội dung số; An toàn trong không gian mạng; Giải quyết vấn đề; Ứng dụng công nghệ mới/AI và định hướng nghề nghiệp số.
- Trong phần I. MỤC TIÊU, thêm mục "Năng lực số" sau Năng lực chung; chọn 1-2 miền phù hợp nhất và thiết kế hoạt động thực hành tự nhiên, khả thi.`;
})() : ''}
${schoolInfo.enableForeignLanguage ? (() => {
  const subjectForFL = schoolInfo.subjectName || 'môn học';
  return `
NĂNG LỰC NGOẠI NGỮ (TIẾNG ANH) - TÍCH HỢP VÀO GIÁO ÁN (CLIL — QĐ 2371/QĐ-TTg):
1. PHẦN I. MỤC TIÊU — thêm mục "Năng lực ngoại ngữ (tiếng Anh chuyên ngành)": nhận biết, phát âm chuẩn 4-8 thuật ngữ tiếng Anh cốt lõi của bài học ${subjectForFL}; đọc hiểu câu hỏi song ngữ cơ bản.
2. PHẦN II. THIẾT BỊ VÀ HỌC LIỆU — bổ sung Bảng từ vựng (Word Bank) kèm phiên âm IPA và nghĩa tiếng Việt.
3. PHẦN III. CÁC HOẠT ĐỘNG DẠY HỌC — lồng ghép thuật ngữ tiếng Anh tự nhiên, có ít nhất 1 bài tập/2 câu hỏi song ngữ Anh-Việt ở Luyện tập.`;
})() : ''}
${schoolInfo.enableDisabilityCompetency ? `
GIÁO DỤC HÒA NHẬP CHO HỌC SINH KHUYẾT TẬT - TÍCH HỢP VÀO GIÁO ÁN:
1. PHẦN I. MỤC TIÊU — bổ sung mục tiêu điều chỉnh cho HSKT (mục tiêu tối thiểu, giảm mức độ yêu cầu, phát triển kỹ năng giao tiếp/hợp tác).
2. CÁC HOẠT ĐỘNG DẠY HỌC — điều chỉnh tinh giản/thay thế phù hợp, dùng đồ dùng trực quan, bố trí bạn hỗ trợ, thêm thời gian.
3. ĐÁNH GIÁ — linh hoạt theo tiến bộ, phối hợp GVBM + GVCN + phụ huynh.` : ''}
${teachingMethodsPrompt || ''}
${competenciesPrompt || ''}

${relevantTextbook ? `TRÍCH ĐOẠN SÁCH GIÁO KHOA LIÊN QUAN (NGUỒN ƯU TIÊN CAO NHẤT):
Giáo án PHẢI bám sát các mục, thuật ngữ, định nghĩa, ví dụ và mức độ kiến thức trong trích đoạn SGK sau:

${relevantTextbook}` : ''}

${relevantReference ? `TÀI LIỆU THAM KHẢO LIÊN QUAN (chỉ dùng khi không mâu thuẫn với SGK):\n${relevantReference}` : ''}

${relevantTeacherIdeas ? `
YÊU CẦU ĐẶC BIỆT TỪ GIÁO VIÊN — BẮT BUỘC THỰC HIỆN:
Đưa CHÍNH XÁC các nội dung sau vào phần phù hợp nhất của giáo án, không được bỏ qua:

${relevantTeacherIdeas}
` : ''}`;

    const response = await this.generateTextWithFallback((model) => ({
      contents: [{ parts: [{ text: prompt }] }],
      config: this.getLessonGenerationConfig(model),
    }));

    const firstDraft = this.cleanGeneratedContent(response.text);
    if (!firstDraft.trim()) {
      throw new Error('AI không trả về nội dung giáo án. Vui lòng thử lại.');
    }

    const firstAssessment = assessLessonQuality(firstDraft, qualityOptions);
    if (firstAssessment.passed) return firstDraft;

    console.warn('Bản nháp giáo án chưa đạt chuẩn, đang yêu cầu bổ sung:', {
      model: response.model,
      score: firstAssessment.score,
      stats: firstAssessment.stats,
      issues: firstAssessment.issues,
    });

    const revisionPrompt = `${prompt}

KIỂM TRA CHẤT LƯỢNG BẢN NHÁP: CHƯA ĐẠT - PHẢI VIẾT LẠI TOÀN BỘ
Các lỗi cần khắc phục:
${firstAssessment.issues.map((issue, index) => `${index + 1}. ${issue}`).join('\n')}

Hãy viết lại TOÀN BỘ giáo án từ đầu. Giữ đúng cấu trúc và nguồn ở trên, nhưng bổ sung nội dung chuyên môn, nhiệm vụ, sản phẩm, ví dụ, bài tập, công thức và lời giải để khắc phục đầy đủ mọi lỗi. Không nhận xét bản nháp, không dùng cụm "đã bổ sung", chỉ trả về giáo án hoàn chỉnh bằng Markdown sạch.

BẢN NHÁP CHƯA ĐẠT (chỉ dùng để nhận ra phần còn thiếu, không được rút gọn theo bản này):
${firstDraft}`;

    try {
      const revisedResponse = await this.generateTextWithFallback(
        (revisionModel) => ({
          contents: [{ parts: [{ text: revisionPrompt }] }],
          config: this.getLessonGenerationConfig(revisionModel),
        }),
        response.model
      );
      const revisedDraft = this.cleanGeneratedContent(revisedResponse.text);
      if (!revisedDraft.trim()) return firstDraft;

      const revisedAssessment = assessLessonQuality(revisedDraft, qualityOptions);
      console.info('Kết quả tự kiểm tra giáo án sau khi bổ sung:', {
        model: revisedResponse.model,
        score: revisedAssessment.score,
        passed: revisedAssessment.passed,
        stats: revisedAssessment.stats,
      });
      return revisedAssessment.score >= firstAssessment.score ? revisedDraft : firstDraft;
    } catch (revisionError) {
      console.warn('Không thể chạy lượt bổ sung, dùng bản nháp đầu tiên:', revisionError);
      return firstDraft;
    }
  }

  /**
   * Hậu xử lý nội dung giáo án sạch đẹp trước khi xem trước & xuất Word:
   * - Bóc khung ```markdown ... ``` nếu AI bọc toàn bài.
   * - Loại bỏ dòng trang trí ASCII rác (═══, ━━━, ───).
   * - Loại bỏ mã nội bộ, trích dẫn hệ thống và placeholder gạch ngang TRONG ô dữ liệu
   *   nhưng GIỮ NGUYÊN hàng separator chuẩn của bảng Markdown (|---|---|).
   * - Giữ nguyên thụt lề đầu dòng của danh sách con.
   */
  private cleanGeneratedContent(content: string): string {
    let text = (content || '').replace(/\r\n?/g, '\n').trim();

    // Bóc code fence bọc toàn bộ giáo án nếu có
    const fullFence = text.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```\s*$/i);
    if (fullFence) {
      text = fullFence[1].trim();
    }

    text = text
      // Loại bỏ mã ID nội bộ: (THPT_NL_CHUNG_03), (THPT_PC_CHAM_CHI), ...
      .replace(/\s*\((?:THPT|THCS|TH)_(?:NL|PC|NLS)[A-Z0-9_]*\)/g, '')
      // Loại bỏ mã [A1], [C2], [B3]... (mã năng lực AI)
      .replace(/(^|\s)\[[A-Z]\d+\]\s*/g, '$1')
      // Loại bỏ (Theo QĐ 2422/QĐ-BGDĐT) hoặc tương tự bị chèn thừa
      .replace(/\s*\(Theo QĐ \d+\/QĐ-BGDĐT\)/gi, '')
      // Xóa dòng kẻ trang trí ASCII thuần túy (═══, ━━━, ───)
      .replace(/^[ \t]*[═━─]{3,}[ \t]*$/gm, '');

    // Xử lý từng dòng: KHÔNG phá dòng separator bảng Markdown |---|---|
    const cleanedLines = text.split('\n').map((rawLine) => {
      const trimmed = rawLine.trim();

      // Giữ nguyên dòng separator bảng Markdown hợp lệ
      if (/^\|[\s\-:|]+\|$/.test(trimmed) && trimmed.includes('-')) {
        return rawLine;
      }

      // Nếu là dòng dữ liệu của bảng Markdown: chỉ xóa placeholder ---- nằm riêng trong ô
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        return rawLine.replace(/(\|\s*)-{4,}(\s*(?=\|))/g, '$1$2');
      }

      // Dòng văn bản thường: xóa dãy gạch ngang placeholder dài (>= 5 dấu), vẫn giữ nguyên thụt lề đầu dòng
      const indentMatch = rawLine.match(/^([ \t]*)/);
      const indent = indentMatch ? indentMatch[1] : '';
      const body = rawLine
        .slice(indent.length)
        .replace(/-{5,}/g, '')
        .replace(/ {3,}/g, ' ');
      return indent + body;
    });

    return cleanedLines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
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
    const prompt = `Bạn là chuyên gia giáo dục Việt Nam. Dựa trên thông tin bên dưới, hãy GỢI Ý các phương pháp dạy học, kĩ thuật dạy học, và hoạt động đặc thù PHÙ HỢP NHẤT.

MÔN HỌC: ${subjectName || 'Chưa xác định'}

NỘI DUNG BÀI HỌC ĐÃ PHÂN TÍCH:
${lessonContent || '(Chưa có nội dung)'}

DANH SÁCH PHƯƠNG PHÁP CÓ SẴN (chọn 3-5 cái phù hợp nhất):
${availableMethods.map((m) => `- id: "${m.id}" → ${m.name}`).join('\n')}

DANH SÁCH KĨ THUẬT DẠY HỌC (chọn 4-6 cái phù hợp nhất, cần đa dạng nhóm):
${availableTechniques.map((t) => `- id: "${t.id}" (${t.group}) → ${t.name}`).join('\n')}

DANH SÁCH HOẠT ĐỘNG ĐẶC THÙ MÔN HỌC (chọn 3-5 cái phù hợp nhất):
${availableActivities.map((a) => `- "${a}"`).join('\n')}

Trả về JSON đúng format:
{"methodIds": ["id1", "id2", ...], "techniqueIds": ["id1", "id2", ...], "activities": ["act1", "act2", ...]}

Chỉ trả về JSON, không kèm giải thích.`;

    const response = await this.generateTextWithFallback((model) => ({
      contents: [{ parts: [{ text: prompt }] }],
      config: this.buildConfig(
        model,
        { maxOutputTokens: 4096, responseMimeType: 'application/json' },
        ThinkingLevel.LOW
      ),
    }));

    const resultText = response.text || '{}';

    try {
      const cleaned = this.stripCodeFences(resultText);
      const parsed = JSON.parse(cleaned);
      return {
        methodIds: Array.isArray(parsed.methodIds) ? parsed.methodIds : [],
        techniqueIds: Array.isArray(parsed.techniqueIds) ? parsed.techniqueIds : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      };
    } catch (e) {
      console.error('Failed to parse suggestMethods JSON:', e, 'Raw:', resultText);
      return { methodIds: [], techniqueIds: [], activities: [] };
    }
  }
}
