import React, { useState, useEffect } from 'react';
import { Key, Info, ExternalLink, X, Cpu } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ModelSelector } from './ModelSelector';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (key: string) => void;
  initialKey: string;
  selectedModel: string;
  onModelSelect: (id: string) => void;
  forceOpen?: boolean; // Không cho đóng khi chưa có key
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen, onClose, onSave, initialKey, selectedModel, onModelSelect, forceOpen
}) => {
  const [key, setKey] = useState(initialKey);

  useEffect(() => {
    setKey(initialKey);
  }, [initialKey]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
        >
          {/* Header */}
          <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Key className="w-5 h-5 text-teal-600" />
              Cài đặt
            </h3>
            {!forceOpen && (
              <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
            {/* API Key Section */}
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 uppercase tracking-wider">
                <Key className="w-4 h-4 text-teal-600" />
                Gemini API Key
              </h4>

              <div className="bg-blue-50 dark:bg-blue-900/20 p-3.5 rounded-xl flex gap-3">
                <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-sm text-blue-800 dark:text-blue-300">
                  <p className="font-medium mb-1">Bạn chưa có API Key?</p>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 underline hover:text-blue-700"
                  >
                    Lấy key miễn phí tại aistudio.google.com <ExternalLink className="w-3 h-3" />
                  </a>
                  <p className="mt-2 text-xs text-blue-600 dark:text-blue-400">💡 Nếu hết quota, lấy API key từ Gmail khác hoặc chờ đến ngày mai.</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-gray-600 dark:text-gray-400">
                  Nhập API Key
                </label>
                <input
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="AIzaSy... hoặc AQ..."
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:ring-2 focus:ring-teal-500 outline-none transition-all text-sm"
                />
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-100 dark:border-gray-700" />

            {/* Model Selection */}
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 uppercase tracking-wider">
                <Cpu className="w-4 h-4 text-violet-600" />
                Chọn Model AI
              </h4>
              <ModelSelector
                selectedModel={selectedModel}
                onSelect={onModelSelect}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="p-6 bg-gray-50 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700 flex gap-3">
            {!forceOpen && (
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-xl font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
              >
                Hủy
              </button>
            )}
            <button
              onClick={() => {
                onSave(key);
                onClose();
              }}
              className="flex-1 px-4 py-2.5 rounded-xl font-medium bg-teal-600 text-white hover:bg-teal-700 shadow-lg shadow-teal-600/20 transition-all"
            >
              Lưu cài đặt
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
