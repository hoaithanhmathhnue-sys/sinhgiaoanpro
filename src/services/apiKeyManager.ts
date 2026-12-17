/**
 * Quản lý kho nhiều API Key cho Gemini API & Agent Platform API (chuẩn api.md v5.0).
 * - Gemini API lưu tại `gemini_api_keys` (tương thích ngược `gemini_api_key`).
 * - Agent Platform API lưu tách biệt tại `agent_platform_api_key`.
 * - Key local dev từ `VITE_GEMINI_API_KEYS` chỉ nạp vào RAM (source: 'env', isHidden: true),
 *   KHÔNG ghi vào localStorage và KHÔNG hiển thị nguyên văn ra giao diện.
 * - Hỗ trợ cooldown thông minh theo cặp (key, model): RPM ~65s (hoặc retryDelay), RPD 15 phút.
 * - KHÔNG bao giờ đánh dấu key invalid khi gặp 429 hoặc 503/5xx/mạng.
 */

import type { AiProvider } from '../types';
import {
  isValidGoogleAiApiKey,
  maskApiKey,
  normalizeGoogleAiApiKey,
  parseMultipleApiKeys,
} from './apiKeyValidation';

export type ManagedKeyStatus = 'active' | 'cooldown' | 'error';

export interface StoredApiKey {
  id: string;
  key: string;
  name: string;
  status: ManagedKeyStatus;
  errorCount: number;
  lastError?: string;
  source: 'user' | 'env';
  isHidden?: boolean;
  /** Cooldown riêng theo từng model: modelId -> timestamp hết hạn (ms) */
  modelCooldowns: Record<string, number>;
}

export interface MaskedApiKeyInfo {
  id: string;
  maskedKey: string;
  name: string;
  status: ManagedKeyStatus;
  errorCount: number;
  lastError?: string;
  isCurrent: boolean;
  activeCooldownModels: number;
  soonestCooldownUntil?: number;
}

export interface AvailableKeyCandidate {
  id: string;
  key: string;
  name: string;
  source: 'user' | 'env';
  isHidden: boolean;
}

const GEMINI_KEYS_STORAGE = 'gemini_api_keys';
const GEMINI_SINGLE_STORAGE = 'gemini_api_key';
const AGENT_KEY_STORAGE = 'agent_platform_api_key';

const MAX_USER_KEYS = 30;
const RPM_DEFAULT_COOLDOWN_MS = 65 * 1000; // ~65s cho giới hạn theo phút (RPM)
const RPD_DEFAULT_COOLDOWN_MS = 15 * 60 * 1000; // 15 phút cho giới hạn theo ngày (RPD)

export class ApiKeyManager {
  private userGeminiKeys: StoredApiKey[] = [];
  private envGeminiKeys: StoredApiKey[] = [];
  private currentIndex = 0;
  private agentPlatformKey = '';

  constructor() {
    this.loadEnvKeysIntoMemory();
    this.loadFromStorage();
  }

  private hasStorage(): boolean {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  }

  private generateId(prefix = 'k'): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /**
   * Nạp key local từ VITE_GEMINI_API_KEYS / VITE_GEMINI_API_KEY vào RAM (không ghi localStorage).
   */
  private loadEnvKeysIntoMemory(): void {
    this.envGeminiKeys = [];
    try {
      const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
      const raw = [metaEnv?.VITE_GEMINI_API_KEYS, metaEnv?.VITE_GEMINI_API_KEY]
        .filter(Boolean)
        .join('\n');
      if (!raw) return;

      const parsed = parseMultipleApiKeys(raw);
      parsed.forEach((clean, idx) => {
        this.envGeminiKeys.push({
          id: `env_${idx + 1}`,
          key: clean,
          name: `Key dự phòng hệ thống #${idx + 1}`,
          status: 'active',
          errorCount: 0,
          source: 'env',
          isHidden: true,
          modelCooldowns: {},
        });
      });
    } catch {
      this.envGeminiKeys = [];
    }
  }

  public loadFromStorage(): void {
    if (!this.hasStorage()) return;

    this.userGeminiKeys = [];
    this.currentIndex = 0;
    this.agentPlatformKey = '';

    try {
      const savedList = localStorage.getItem(GEMINI_KEYS_STORAGE);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item?.source === 'env' || item?.isHidden) continue;
            const clean = normalizeGoogleAiApiKey(String(item?.key || ''));
            if (
              isValidGoogleAiApiKey(clean) &&
              !this.userGeminiKeys.some((k) => k.key === clean)
            ) {
              const rawCooldowns =
                item?.modelCooldowns && typeof item.modelCooldowns === 'object'
                  ? (item.modelCooldowns as Record<string, unknown>)
                  : {};
              const cleanCooldowns: Record<string, number> = {};
              const now = Date.now();
              for (const [m, ts] of Object.entries(rawCooldowns)) {
                if (typeof ts === 'number' && ts > now) {
                  cleanCooldowns[m] = ts;
                }
              }

              this.userGeminiKeys.push({
                id: String(item.id || this.generateId()),
                key: clean,
                name: String(item.name || `Key #${this.userGeminiKeys.length + 1}`),
                status: item.status === 'error' ? 'error' : 'active',
                errorCount: Number(item.errorCount) || 0,
                lastError: typeof item.lastError === 'string' ? item.lastError : undefined,
                source: 'user',
                isHidden: false,
                modelCooldowns: cleanCooldowns,
              });
            }
          }
        }
      }

      // Tương thích ngược: di trú key đơn cũ từ `gemini_api_key` nếu chưa có trong danh sách
      const legacySingle = normalizeGoogleAiApiKey(
        localStorage.getItem(GEMINI_SINGLE_STORAGE) || ''
      );
      if (
        isValidGoogleAiApiKey(legacySingle) &&
        !this.userGeminiKeys.some((k) => k.key === legacySingle)
      ) {
        this.userGeminiKeys.unshift({
          id: this.generateId(),
          key: legacySingle,
          name: 'Key chính',
          status: 'active',
          errorCount: 0,
          source: 'user',
          isHidden: false,
          modelCooldowns: {},
        });
      }

      const savedAgent = normalizeGoogleAiApiKey(localStorage.getItem(AGENT_KEY_STORAGE) || '');
      if (isValidGoogleAiApiKey(savedAgent)) {
        this.agentPlatformKey = savedAgent;
      }

      this.pruneExpiredCooldowns();
    } catch {
      this.userGeminiKeys = [];
      this.currentIndex = 0;
    }
  }

  private getAllGeminiPool(): StoredApiKey[] {
    // Ưu tiên kho key của người dùng theo vòng từ currentIndex, sau đó mới tới env keys ẩn trong RAM
    const orderedUsers: StoredApiKey[] = [];
    if (this.userGeminiKeys.length > 0) {
      const start = this.currentIndex % this.userGeminiKeys.length;
      for (let i = 0; i < this.userGeminiKeys.length; i++) {
        orderedUsers.push(this.userGeminiKeys[(start + i) % this.userGeminiKeys.length]);
      }
    }

    const userKeySet = new Set(orderedUsers.map((k) => k.key));
    const extraEnv = this.envGeminiKeys.filter((k) => !userKeySet.has(k.key));
    return [...orderedUsers, ...extraEnv];
  }

  private pruneExpiredCooldowns(): boolean {
    const now = Date.now();
    let changed = false;
    for (const item of [...this.userGeminiKeys, ...this.envGeminiKeys]) {
      for (const [model, until] of Object.entries(item.modelCooldowns)) {
        if (now >= until) {
          delete item.modelCooldowns[model];
          changed = true;
        }
      }
      if (item.status === 'cooldown' && Object.keys(item.modelCooldowns).length === 0) {
        item.status = 'active';
        item.lastError = undefined;
        changed = true;
      }
    }
    return changed;
  }

  private persist(): void {
    if (!this.hasStorage()) return;
    try {
      // Tuyệt đối chỉ lưu key của người dùng (source === 'user'), KHÔNG lưu env keys vào localStorage
      const safeToStore = this.userGeminiKeys.map((k) => ({
        id: k.id,
        key: k.key,
        name: k.name,
        status: k.status,
        errorCount: k.errorCount,
        lastError: k.lastError,
        modelCooldowns: k.modelCooldowns,
      }));
      localStorage.setItem(GEMINI_KEYS_STORAGE, JSON.stringify(safeToStore));

      const primary =
        this.userGeminiKeys[this.currentIndex]?.key || this.userGeminiKeys[0]?.key || '';
      if (primary) {
        localStorage.setItem(GEMINI_SINGLE_STORAGE, primary);
      } else {
        localStorage.removeItem(GEMINI_SINGLE_STORAGE);
      }

      if (this.agentPlatformKey) {
        localStorage.setItem(AGENT_KEY_STORAGE, this.agentPlatformKey);
      } else {
        localStorage.removeItem(AGENT_KEY_STORAGE);
      }
    } catch {
      // Bỏ qua lỗi quota của localStorage
    }
  }

  public addGeminiKey(rawKey: string, name?: string): { ok: boolean; message: string } {
    const clean = normalizeGoogleAiApiKey(rawKey);
    if (!isValidGoogleAiApiKey(clean)) {
      return {
        ok: false,
        message: 'API Key phải bắt đầu bằng AIza... hoặc AQ... và đủ độ dài (không có khoảng trắng).',
      };
    }
    if (this.userGeminiKeys.some((k) => k.key === clean)) {
      return { ok: false, message: 'API Key này đã có trong kho key.' };
    }
    if (this.userGeminiKeys.length >= MAX_USER_KEYS) {
      return {
        ok: false,
        message: `Chỉ hỗ trợ lưu tối đa ${MAX_USER_KEYS} API Key trong kho xoay vòng.`,
      };
    }
    this.userGeminiKeys.push({
      id: this.generateId(),
      key: clean,
      name: (name || '').trim() || `Gemini Key #${this.userGeminiKeys.length + 1}`,
      status: 'active',
      errorCount: 0,
      source: 'user',
      isHidden: false,
      modelCooldowns: {},
    });
    if (this.userGeminiKeys.length === 1) {
      this.currentIndex = 0;
    }
    this.persist();
    return { ok: true, message: 'Đã thêm API Key thành công.' };
  }

  public addMultipleGeminiKeys(rawKeys: string[]): { added: number; skipped: number } {
    let added = 0;
    let skipped = 0;
    for (const raw of rawKeys) {
      const res = this.addGeminiKey(raw);
      if (res.ok) added++;
      else skipped++;
    }
    return { added, skipped };
  }

  public removeGeminiKey(id: string): void {
    const idx = this.userGeminiKeys.findIndex((k) => k.id === id);
    if (idx === -1) return;
    this.userGeminiKeys.splice(idx, 1);
    if (this.userGeminiKeys.length === 0) {
      this.currentIndex = 0;
    } else if (idx < this.currentIndex) {
      this.currentIndex = Math.max(0, this.currentIndex - 1);
    } else if (this.currentIndex >= this.userGeminiKeys.length) {
      this.currentIndex = this.userGeminiKeys.length - 1;
    }
    this.persist();
  }

  public setCurrentGeminiKeyById(id: string): boolean {
    const idx = this.userGeminiKeys.findIndex((k) => k.id === id);
    if (idx === -1) return false;
    this.currentIndex = idx;
    this.persist();
    return true;
  }

  public getRawUserGeminiKeyById(id: string): string | null {
    return this.userGeminiKeys.find((k) => k.id === id)?.key || null;
  }

  public getRawAgentPlatformKey(): string {
    return this.agentPlatformKey;
  }

  public setAgentPlatformKey(rawKey: string): { ok: boolean; message: string } {
    const trimmed = (rawKey || '').trim();
    if (!trimmed) {
      this.agentPlatformKey = '';
      this.persist();
      return { ok: true, message: 'Đã xóa Agent Platform API Key.' };
    }
    const clean = normalizeGoogleAiApiKey(trimmed);
    if (!isValidGoogleAiApiKey(clean)) {
      return {
        ok: false,
        message: 'Agent Platform API Key phải bắt đầu bằng AQ... hoặc AIza... và đủ độ dài.',
      };
    }
    this.agentPlatformKey = clean;
    this.persist();
    return { ok: true, message: 'Đã lưu Agent Platform API Key.' };
  }

  public getMaskedAgentPlatformKey(): string {
    return this.agentPlatformKey ? maskApiKey(this.agentPlatformKey) : '';
  }

  public getHiddenEnvKeyCount(): number {
    return this.envGeminiKeys.length;
  }

  public hasKeyForProvider(provider: AiProvider): boolean {
    if (provider === 'agent-platform') {
      return Boolean(this.agentPlatformKey);
    }
    return this.userGeminiKeys.length > 0 || this.envGeminiKeys.length > 0;
  }

  public getActiveKey(provider: AiProvider = 'gemini'): string {
    if (provider === 'agent-platform') {
      return this.agentPlatformKey;
    }
    if (this.pruneExpiredCooldowns()) {
      this.persist();
    }
    const pool = this.getAllGeminiPool();
    const ready = pool.find((k) => k.status !== 'error');
    return ready?.key || pool[0]?.key || '';
  }

  /**
   * Trả về TẤT CẢ các key sẵn sàng cho một model cụ thể (không bị lỗi vĩnh viễn và chưa cooldown trên model đó).
   * Dùng để duyệt xoay vòng toàn bộ kho key trên từng model (không giới hạn 3 lần).
   */
  public getAvailableKeysForModel(model: string): AvailableKeyCandidate[] {
    if (this.pruneExpiredCooldowns()) {
      this.persist();
    }
    const now = Date.now();
    return this.getAllGeminiPool()
      .filter((item) => {
        if (item.status === 'error') return false;
        const until = item.modelCooldowns[model];
        return !until || now >= until;
      })
      .map((item) => ({
        id: item.id,
        key: item.key,
        name: item.name,
        source: item.source,
        isHidden: Boolean(item.isHidden),
      }));
  }

  /**
   * Đánh dấu cặp (key, model) tạm nghỉ khi gặp 429 / RESOURCE_EXHAUSTED / RATE_LIMIT.
   * TUYỆT ĐỐI KHÔNG đánh dấu key là error/invalid!
   */
  public markKeyModelRateLimited(
    key: string,
    model: string,
    options: { isRpd?: boolean; retryAfterSec?: number } = {}
  ): { cooldownMs: number; keyName: string } {
    const target = [...this.userGeminiKeys, ...this.envGeminiKeys].find((k) => k.key === key);
    const retryMs =
      options.retryAfterSec && options.retryAfterSec > 0
        ? Math.min(Math.max(options.retryAfterSec * 1000, 10_000), 180_000)
        : undefined;
    const cooldownMs = options.isRpd
      ? RPD_DEFAULT_COOLDOWN_MS
      : retryMs ?? RPM_DEFAULT_COOLDOWN_MS;

    if (target) {
      target.modelCooldowns[model] = Date.now() + cooldownMs;
      target.errorCount += 1;
      target.lastError = options.isRpd
        ? `Hết hạn mức ngày (RPD) trên ${model}`
        : `Tạm nghỉ giới hạn tốc độ (RPM) trên ${model}`;
      if (target.status !== 'error') {
        target.status = 'cooldown';
      }
      // Chuyển con trỏ sang key người dùng kế tiếp nếu key hiện tại vừa chạm giới hạn
      if (target.source === 'user' && this.userGeminiKeys.length > 1) {
        const idx = this.userGeminiKeys.findIndex((k) => k.id === target.id);
        if (idx === this.currentIndex) {
          this.currentIndex = (this.currentIndex + 1) % this.userGeminiKeys.length;
        }
      }
      if (target.source === 'user') {
        this.persist();
      }
      return { cooldownMs, keyName: target.name };
    }
    return { cooldownMs, keyName: 'API Key' };
  }

  /**
   * Chỉ đánh dấu key `error` khi gặp 401 (INVALID_API_KEY) hoặc 403 (PERMISSION_DENIED trên Gemini API).
   */
  public markKeyInvalid(key: string, reason: string): string {
    const target = [...this.userGeminiKeys, ...this.envGeminiKeys].find((k) => k.key === key);
    if (!target) return 'API Key';
    target.status = 'error';
    target.errorCount += 1;
    target.lastError = reason;
    target.modelCooldowns = {};
    if (target.source === 'user') {
      if (this.userGeminiKeys.length > 1) {
        const idx = this.userGeminiKeys.findIndex((k) => k.id === target.id);
        if (idx === this.currentIndex) {
          this.currentIndex = (this.currentIndex + 1) % this.userGeminiKeys.length;
        }
      }
      this.persist();
    }
    return target.name;
  }

  /**
   * Ghi nhận key hoạt động bình thường trở lại (sau khi gọi thành công hoặc test key OK).
   */
  public markKeySuccess(key: string, model?: string): void {
    const target = [...this.userGeminiKeys, ...this.envGeminiKeys].find((k) => k.key === key);
    if (!target) return;
    if (model && target.modelCooldowns[model]) {
      delete target.modelCooldowns[model];
    }
    if (target.status === 'error' || Object.keys(target.modelCooldowns).length === 0) {
      target.status = 'active';
      target.lastError = undefined;
    }
    if (target.source === 'user') {
      this.persist();
    }
  }

  /**
   * Tìm thời gian cooldown còn lại ngắn nhất (ms) trên danh sách model để phục vụ Tầng 4 (chờ ngắn <= 35s).
   */
  public getSoonestCooldownMs(models: readonly string[]): number | null {
    const now = Date.now();
    let soonest: number | null = null;
    for (const item of this.getAllGeminiPool()) {
      if (item.status === 'error') continue;
      for (const model of models) {
        const until = item.modelCooldowns[model];
        if (until && until > now) {
          const remaining = until - now;
          if (soonest === null || remaining < soonest) {
            soonest = remaining;
          }
        }
      }
    }
    return soonest;
  }

  public getMaskedGeminiKeys(): MaskedApiKeyInfo[] {
    if (this.pruneExpiredCooldowns()) {
      this.persist();
    }
    const now = Date.now();
    return this.userGeminiKeys.map((item, index) => {
      const activeCooldownTimes = Object.values(item.modelCooldowns).filter((ts) => ts > now);
      const soonestCooldownUntil =
        activeCooldownTimes.length > 0 ? Math.min(...activeCooldownTimes) : undefined;
      const computedStatus: ManagedKeyStatus =
        item.status === 'error'
          ? 'error'
          : activeCooldownTimes.length > 0
            ? 'cooldown'
            : 'active';

      return {
        id: item.id,
        maskedKey: maskApiKey(item.key),
        name: item.name,
        status: computedStatus,
        errorCount: item.errorCount,
        lastError: item.lastError,
        isCurrent: index === this.currentIndex,
        activeCooldownModels: activeCooldownTimes.length,
        soonestCooldownUntil,
      };
    });
  }

  public getStats(): {
    total: number;
    userTotal: number;
    envTotal: number;
    active: number;
    cooldown: number;
    error: number;
  } {
    this.pruneExpiredCooldowns();
    const now = Date.now();
    const all = this.getAllGeminiPool();
    let active = 0;
    let cooldown = 0;
    let error = 0;
    for (const k of all) {
      const hasCooldown = Object.values(k.modelCooldowns).some((ts) => ts > now);
      if (k.status === 'error') error++;
      else if (hasCooldown) cooldown++;
      else active++;
    }
    return {
      total: all.length,
      userTotal: this.userGeminiKeys.length,
      envTotal: this.envGeminiKeys.length,
      active,
      cooldown,
      error,
    };
  }

  public resetAllKeys(): void {
    for (const item of [...this.userGeminiKeys, ...this.envGeminiKeys]) {
      item.status = 'active';
      item.errorCount = 0;
      item.lastError = undefined;
      item.modelCooldowns = {};
    }
    this.currentIndex = 0;
    this.persist();
  }

  public clearAllUserKeys(): void {
    this.userGeminiKeys = [];
    this.currentIndex = 0;
    this.agentPlatformKey = '';
    if (this.hasStorage()) {
      localStorage.removeItem(GEMINI_KEYS_STORAGE);
      localStorage.removeItem(GEMINI_SINGLE_STORAGE);
      localStorage.removeItem(AGENT_KEY_STORAGE);
    }
  }
}

export const apiKeyManager = new ApiKeyManager();
