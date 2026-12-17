import React, { useState, useEffect } from 'react';
import {
  Key,
  Info,
  ExternalLink,
  X,
  Cpu,
  Server,
  Sparkles,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  FlaskConical,
  ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { ModelSelector } from './ModelSelector';
import { AiProvider } from '../types';
import {
  GEMINI_MODELS,
  AGENT_PLATFORM_MODELS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_AGENT_PLATFORM_MODEL,
} from '../utils/constants';
import { apiKeyManager, MaskedApiKeyInfo } from '../services/apiKeyManager';
import { isValidGoogleAiApiKey, parseMultipleApiKeys } from '../services/apiKeyValidation';
import { testSingleApiKey, ServerProxyStatus } from '../services/geminiService';
import { cn } from '../lib/utils';

export interface SaveConfigPayload {
  provider: AiProvider;
  geminiApiKey: string;
  agentPlatformApiKey: string;
  apiKey: string;
  model: string;
}

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: SaveConfigPayload) => void;
  provider: AiProvider;
  selectedModel: string;
  onModelSelect: (id: string) => void;
  proxyStatus: ServerProxyStatus;
  forceOpen?: boolean;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  onClose,
  onSave,
  provider: initialProvider,
  selectedModel: initialModel,
  onModelSelect,
  proxyStatus,
  forceOpen,
}) => {
  const [activeProvider, setActiveProvider] = useState<AiProvider>(initialProvider || 'gemini');
  const [currentModel, setCurrentModel] = useState(initialModel || DEFAULT_GEMINI_MODEL);

  // Gemini multi-key state
  const [geminiKeys, setGeminiKeys] = useState<MaskedApiKeyInfo[]>([]);
  const [newGeminiInput, setNewGeminiInput] = useState('');
  const [newGeminiName, setNewGeminiName] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);

  // Agent Platform single-key state (tách biệt hoàn toàn)
  const [agentInput, setAgentInput] = useState('');
  const [maskedAgentKey, setMaskedAgentKey] = useState('');

  // Feedback & key testing state
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});

  const hiddenEnvCount = apiKeyManager.getHiddenEnvKeyCount();

  const refreshKeysState = () => {
    setGeminiKeys(apiKeyManager.getMaskedGeminiKeys());
    setMaskedAgentKey(apiKeyManager.getMaskedAgentPlatformKey());
  };

  useEffect(() => {
    if (isOpen) {
      const normalizedProvider: AiProvider =
        initialProvider === 'agent-platform' ? 'agent-platform' : 'gemini';
      setActiveProvider(normalizedProvider);
      setCurrentModel(
        initialModel ||
          (normalizedProvider === 'agent-platform'
            ? DEFAULT_AGENT_PLATFORM_MODEL
            : DEFAULT_GEMINI_MODEL)
      );
      setNewGeminiInput('');
      setNewGeminiName('');
      setAgentInput('');
      setFeedback(null);
      setTestResults({});
      refreshKeysState();
    }
  }, [initialProvider, initialModel, isOpen]);

  const handleProviderChange = (newProvider: AiProvider) => {
    setActiveProvider(newProvider);
    setFeedback(null);

    if (newProvider === 'agent-platform') {
      const isCompatible = AGENT_PLATFORM_MODELS.some((m) => m.id === currentModel);
      if (!isCompatible) {
        setCurrentModel(DEFAULT_AGENT_PLATFORM_MODEL);
      }
    } else {
      const isCompatible = GEMINI_MODELS.some((m) => m.id === currentModel);
      if (!isCompatible) {
        setCurrentModel(DEFAULT_GEMINI_MODEL);
      }
    }
  };

  const handleModelChange = (modelId: string) => {
    setCurrentModel(modelId);
    if (activeProvider === initialProvider) {
      onModelSelect(modelId);
    }
  };

  const handleAddGeminiKeys = () => {
    const raw = newGeminiInput.trim();
    if (!raw) {
      setFeedback({ type: 'error', text: 'Vui lòng dán ít nhất 1 Gemini API Key.' });
      return;
    }

    const multiKeys = parseMultipleApiKeys(raw);
    if (multiKeys.length > 1) {
      const { added, skipped } = apiKeyManager.addMultipleGeminiKeys(multiKeys);
      setFeedback({
        type: added > 0 ? 'ok' : 'error',
        text:
          added > 0
            ? `Đã thêm ${added} API Key vào kho xoay vòng${skipped > 0 ? ` (bỏ qua ${skipped} key trùng/lỗi)` : ''}.`
            : 'Các API Key bạn dán đã tồn tại hoặc không đúng định dạng (AIza... / AQ...).',
      });
      if (added > 0) {
        setNewGeminiInput('');
        setNewGeminiName('');
        refreshKeysState();
      }
      return;
    }

    const res = apiKeyManager.addGeminiKey(raw, newGeminiName);
    setFeedback({ type: res.ok ? 'ok' : 'error', text: res.message });
    if (res.ok) {
      setNewGeminiInput('');
      setNewGeminiName('');
      refreshKeysState();
    }
  };

  const handleSaveAgentKey = () => {
    const res = apiKeyManager.setAgentPlatformKey(agentInput);
    setFeedback({ type: res.ok ? 'ok' : 'error', text: res.message });
    if (res.ok) {
      setAgentInput('');
      refreshKeysState();
    }
  };

  const handleTestGeminiKey = async (id: string) => {
    const rawKey = apiKeyManager.getRawUserGeminiKeyById(id);
    if (!rawKey) return;
    setTestingKeyId(id);
    try {
      const result = await testSingleApiKey(rawKey, 'gemini', currentModel);
      setTestResults((prev) => ({
        ...prev,
        [id]: { ok: result.ok, message: result.message },
      }));
      refreshKeysState();
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleTestAgentKey = async () => {
    const rawKey = agentInput.trim() || apiKeyManager.getRawAgentPlatformKey();
    if (!rawKey) {
      setFeedback({ type: 'error', text: 'Chưa có Agent Platform API Key để kiểm tra.' });
      return;
    }
    if (!isValidGoogleAiApiKey(rawKey)) {
      setFeedback({
        type: 'error',
        text: 'Agent Platform API Key phải bắt đầu bằng AQ... hoặc AIza... và đủ độ dài.',
      });
      return;
    }
    setTestingKeyId('agent-platform');
    try {
      const result = await testSingleApiKey(rawKey, 'agent-platform', currentModel);
      setTestResults((prev) => ({
        ...prev,
        'agent-platform': { ok: result.ok, message: result.message },
      }));
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleSave = () => {
    // Nếu người dùng vừa dán key vào ô nhập nhưng quên bấm "Thêm key" / "Lưu key", tự lưu giúp luôn
    if (activeProvider === 'gemini' && newGeminiInput.trim()) {
      const multi = parseMultipleApiKeys(newGeminiInput);
      if (multi.length > 1) {
        apiKeyManager.addMultipleGeminiKeys(multi);
      } else {
        const res = apiKeyManager.addGeminiKey(newGeminiInput, newGeminiName);
        if (!res.ok && !res.message.includes('đã có')) {
          setFeedback({ type: 'error', text: res.message });
          return;
        }
      }
      setNewGeminiInput('');
      setNewGeminiName('');
      refreshKeysState();
    }

    if (activeProvider === 'agent-platform' && agentInput.trim()) {
      const res = apiKeyManager.setAgentPlatformKey(agentInput);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.message });
        return;
      }
      setAgentInput('');
      refreshKeysState();
    }

    const canUseGemini =
      apiKeyManager.hasKeyForProvider('gemini') || Boolean(proxyStatus.available);
    const canUseAgent = apiKeyManager.hasKeyForProvider('agent-platform');

    if (activeProvider === 'gemini' && !canUseGemini) {
      setFeedback({
        type: 'error',
        text: 'Vui lòng nhập ít nhất 1 Gemini API Key (AIza... hoặc AQ...) để sử dụng.',
      });
      return;
    }

    if (activeProvider === 'agent-platform' && !canUseAgent) {
      setFeedback({
        type: 'error',
        text: 'Vui lòng nhập Agent Platform API Key để sử dụng dịch vụ này.',
      });
      return;
    }

    const activeGeminiKey = apiKeyManager.getActiveKey('gemini');
    const activeAgentKey = apiKeyManager.getRawAgentPlatformKey();

    onSave({
      provider: activeProvider,
      geminiApiKey: activeGeminiKey,
      agentPlatformApiKey: activeAgentKey,
      apiKey: activeProvider === 'agent-platform' ? activeAgentKey : activeGeminiKey,
      model: currentModel,
    });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]"
        >
          {/* Header */}
          <div className="p-5 sm:p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center bg-gray-50/70 dark:bg-gray-800/70">
            <div>
              <h3 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Key className="w-5 h-5 text-teal-600" />
                Cài đặt AI Provider, Kho API Key & Model
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Hỗ trợ xoay vòng nhiều API Key (chống hết quota 429) và tự đổi model Free Tier dự phòng (chống quá tải 503)
              </p>
            </div>
            {!forceOpen && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                aria-label="Đóng cửa sổ cài đặt"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1">
            {/* Trạng thái Server Proxy ngầm (nếu Vercel cấu hình GEMINI_API_KEYS) */}
            {proxyStatus.available && (
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Kho key dự phòng trên máy chủ đang hoạt động ({proxyStatus.keyCount} key ẩn bảo mật)
                  </p>
                  <p className="mt-0.5 text-emerald-700 dark:text-emerald-300">
                    Khi chọn Gemini API, ứng dụng có thể chạy ngay hoặc tự động dự phòng qua máy chủ khi key cá nhân tạm hết quota.
                  </p>
                </div>
              </div>
            )}

            {/* 1. Chọn Dịch vụ AI (thủ công, không tự suy đoán từ tiền tố key) */}
            <div className="space-y-3">
              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider block">
                1. Chọn dịch vụ AI (lưu API Key tách biệt)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleProviderChange('gemini')}
                  className={cn(
                    'p-4 rounded-xl border-2 text-left transition-all flex items-start gap-3',
                    activeProvider === 'gemini'
                      ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30 text-teal-950 dark:text-teal-100 shadow-sm'
                      : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 hover:border-teal-300'
                  )}
                >
                  <Sparkles className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-sm">Gemini API</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Google AI Studio — Miễn phí Gemini 4 Hydrogen & xoay nhiều key
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleProviderChange('agent-platform')}
                  className={cn(
                    'p-4 rounded-xl border-2 text-left transition-all flex items-start gap-3',
                    activeProvider === 'agent-platform'
                      ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-100 shadow-sm'
                      : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 hover:border-indigo-300'
                  )}
                >
                  <Server className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-sm">Agent Platform API</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Google Cloud Agent Platform — lưu key tách biệt
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* 2. Kho API Key cho dịch vụ đang chọn */}
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-2">
                  <Key className="w-4 h-4 text-teal-600" />
                  2. {activeProvider === 'gemini' ? 'Kho Gemini API Key (hỗ trợ dán nhiều key)' : 'Agent Platform API Key'}
                </h4>
                {activeProvider === 'gemini' ? (
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                  >
                    Lấy key miễn phí tại Google AI Studio <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <a
                    href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Hướng dẫn tạo key Agent Platform <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {activeProvider === 'gemini' ? (
                <div className="space-y-3">
                  <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-xl flex gap-2.5 text-xs text-blue-800 dark:text-blue-300">
                    <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <p>
                      Mẹo chống hết quota 429: Bạn có thể dán <strong>nhiều API Key cùng lúc</strong> (mỗi dòng 1 key từ nhiều Gmail khác nhau). Hỗ trợ cả key <code>AIzaSy...</code> và key mới <code>AQ...</code>.
                    </p>
                  </div>

                  {/* Ô dán 1 hoặc nhiều key */}
                  <div className="space-y-2">
                    <div className="relative">
                      {showKeyInput ? (
                        <textarea
                          rows={3}
                          value={newGeminiInput}
                          onChange={(e) => {
                            setNewGeminiInput(e.target.value);
                            setFeedback(null);
                          }}
                          placeholder={'Dán 1 hoặc nhiều API Key (AIzaSy... hoặc AQ...), mỗi dòng 1 key hoặc cách nhau dấu phẩy...'}
                          className="w-full px-4 py-2.5 pr-10 rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:ring-2 focus:ring-teal-500 outline-none text-xs font-mono"
                        />
                      ) : (
                        <input
                          type="password"
                          value={newGeminiInput}
                          onChange={(e) => {
                            setNewGeminiInput(e.target.value);
                            setFeedback(null);
                          }}
                          placeholder="Dán API Key (AIzaSy... hoặc AQ...) — bấm biểu tượng mắt để dán nhiều dòng"
                          className="w-full px-4 py-2.5 pr-10 rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:ring-2 focus:ring-teal-500 outline-none text-sm font-mono"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setShowKeyInput((v) => !v)}
                        className="absolute right-2.5 top-2.5 p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                        title={showKeyInput ? 'Ẩn ký tự key' : 'Hiện / dán nhiều key cùng lúc'}
                      >
                        {showKeyInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={newGeminiName}
                        onChange={(e) => setNewGeminiName(e.target.value)}
                        placeholder="Tên gợi nhớ (tùy chọn, VD: Gmail chính, Gmail 2...)"
                        className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-xs outline-none focus:ring-2 focus:ring-teal-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddGeminiKeys}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        Thêm key
                      </button>
                    </div>
                  </div>

                  {hiddenEnvCount > 0 && (
                    <div className="text-xs px-3 py-2 rounded-lg bg-teal-50 dark:bg-teal-900/20 text-teal-700 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800">
                      Đang nạp sẵn <strong>{hiddenEnvCount}</strong> key dự phòng ẩn từ cấu hình môi trường cục bộ (không lưu trong localStorage).
                    </div>
                  )}

                  {/* Danh sách key đã lưu */}
                  {geminiKeys.length > 0 && (
                    <div className="space-y-2 bg-gray-50 dark:bg-gray-900/60 p-3 rounded-xl border border-gray-200 dark:border-gray-700">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-gray-700 dark:text-gray-200">
                          Kho key của bạn ({geminiKeys.length} key)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            apiKeyManager.resetAllKeys();
                            setTestResults({});
                            refreshKeysState();
                            setFeedback({ type: 'ok', text: 'Đã đặt lại trạng thái tất cả API Key.' });
                          }}
                          className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline font-medium"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Đặt lại trạng thái
                        </button>
                      </div>

                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                        {geminiKeys.map((k) => {
                          const testRes = testResults[k.id];
                          return (
                            <div
                              key={k.id}
                              className="p-2.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={cn(
                                      'w-2.5 h-2.5 rounded-full shrink-0',
                                      k.status === 'active'
                                        ? 'bg-emerald-500'
                                        : k.status === 'cooldown'
                                          ? 'bg-amber-500'
                                          : 'bg-red-500'
                                    )}
                                    title={
                                      k.status === 'active'
                                        ? 'Sẵn sàng'
                                        : k.status === 'cooldown'
                                          ? 'Đang tạm nghỉ trên một số model'
                                          : 'Key lỗi'
                                    }
                                  />
                                  <span className="font-semibold text-gray-800 dark:text-gray-100 truncate">
                                    {k.name}
                                  </span>
                                  <code className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                                    {k.maskedKey}
                                  </code>
                                  {k.isCurrent && (
                                    <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-[10px] font-bold">
                                      Ưu tiên
                                    </span>
                                  )}
                                  {k.status === 'cooldown' && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                                      Tạm nghỉ ({k.activeCooldownModels} model)
                                    </span>
                                  )}
                                  {k.status === 'error' && (
                                    <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 text-[10px] font-semibold">
                                      Lỗi
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {!k.isCurrent && k.status !== 'error' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        apiKeyManager.setCurrentGeminiKeyById(k.id);
                                        refreshKeysState();
                                      }}
                                      className="px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-teal-100 dark:hover:bg-teal-900/40 text-[11px] font-medium"
                                    >
                                      Dùng trước
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={testingKeyId !== null}
                                    onClick={() => handleTestGeminiKey(k.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-[11px] font-medium disabled:opacity-50"
                                    title="Kiểm tra nhanh kết nối của key này"
                                  >
                                    {testingKeyId === k.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <FlaskConical className="w-3 h-3" />
                                    )}
                                    Test
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      apiKeyManager.removeGeminiKey(k.id);
                                      refreshKeysState();
                                    }}
                                    className="p-1 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                                    title="Xóa API Key này"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {testRes && (
                                <p
                                  className={cn(
                                    'text-[11px] flex items-center gap-1',
                                    testRes.ok
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  )}
                                >
                                  {testRes.ok ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                  <span>{testRes.message}</span>
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="bg-indigo-50 dark:bg-indigo-900/20 p-3 rounded-xl flex gap-2.5 text-xs text-indigo-800 dark:text-indigo-300">
                    <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <p>
                      Key Agent Platform được lưu tách biệt hoàn toàn với Gemini API Key. Hỗ trợ cả định dạng <code>AQ...</code> và <code>AIza...</code>.
                    </p>
                  </div>

                  {maskedAgentKey && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
                        <span className="font-semibold text-gray-700 dark:text-gray-200">
                          Key đang lưu:
                        </span>
                        <code className="font-mono text-gray-500">{maskedAgentKey}</code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={testingKeyId !== null}
                          onClick={handleTestAgentKey}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-[11px] font-medium disabled:opacity-50"
                        >
                          {testingKeyId === 'agent-platform' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <FlaskConical className="w-3 h-3" />
                          )}
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            apiKeyManager.setAgentPlatformKey('');
                            refreshKeysState();
                            setFeedback({ type: 'ok', text: 'Đã xóa Agent Platform API Key.' });
                          }}
                          className="p-1 rounded-md text-gray-400 hover:text-red-500"
                          title="Xóa Agent Platform API Key"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={agentInput}
                      onChange={(e) => {
                        setAgentInput(e.target.value);
                        setFeedback(null);
                      }}
                      placeholder="Nhập Agent Platform API Key mới (AQ... hoặc AIza...)"
                      className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSaveAgentKey}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shrink-0"
                    >
                      Lưu key
                    </button>
                  </div>

                  {testResults['agent-platform'] && (
                    <p
                      className={cn(
                        'text-xs flex items-center gap-1.5',
                        testResults['agent-platform'].ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      )}
                    >
                      {testResults['agent-platform'].ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{testResults['agent-platform'].message}</span>
                    </p>
                  )}
                </div>
              )}

              {feedback && (
                <div
                  className={cn(
                    'flex items-center gap-2 text-xs px-3 py-2 rounded-xl font-medium',
                    feedback.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300'
                  )}
                >
                  {feedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}
            </div>

            <div className="border-t border-gray-100 dark:border-gray-700" />

            {/* 3. Chọn Model tương ứng với Provider */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-2">
                <Cpu className="w-4 h-4 text-violet-600" />
                3. Chọn Model ưu tiên ({activeProvider === 'agent-platform' ? 'Agent Platform API' : 'Gemini API — Free Tier'})
              </h4>
              <ModelSelector
                provider={activeProvider}
                selectedModel={currentModel}
                onSelect={handleModelChange}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700 flex gap-3">
            {!forceOpen && (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-xl font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-sm"
              >
                Đóng
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 px-4 py-2.5 rounded-xl font-semibold bg-teal-600 text-white hover:bg-teal-700 shadow-lg shadow-teal-600/20 transition-all text-sm"
            >
              Lưu cấu hình
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
