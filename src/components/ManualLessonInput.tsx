import React, { useState } from 'react';
import { PenLine, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../lib/utils';

export interface ManualLessonEntry {
  loai: 'tiet' | 'bai';  // Loại: theo tiết hoặc theo bài
  tiet: string;           // Số tiết (cho loại 'tiet') hoặc để trống (cho loại 'bai')
  tenBai: string;         // Tên bài (cho loại 'bai')
  noiDung: string;
  chuDe: string;
}

interface ManualLessonInputProps {
  entries: ManualLessonEntry[];
  onChange: (entries: ManualLessonEntry[]) => void;
}

export const ManualLessonInput: React.FC<ManualLessonInputProps> = ({
  entries,
  onChange,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const addEntry = (loai: 'tiet' | 'bai') => {
    onChange([...entries, { loai, tiet: '', tenBai: '', noiDung: '', chuDe: '' }]);
    setIsExpanded(true);
  };

  const removeEntry = (index: number) => {
    onChange(entries.filter((_, i) => i !== index));
  };

  const updateEntry = (index: number, field: keyof ManualLessonEntry, value: string) => {
    const updated = entries.map((e, i) => i === index ? { ...e, [field]: value } : e);
    onChange(updated);
  };

  const validCount = entries.filter(e => e.loai === 'bai' ? e.tenBai?.trim() : e.tiet?.trim()).length;

  return (
    <div className="rounded-xl border border-gray-100 dark:border-gray-800 overflow-hidden">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between p-3 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <PenLine className="w-4 h-4 text-violet-500" />
          <span className="font-semibold text-sm">Khai báo bài học / tiết học</span>
          {validCount > 0 && (
            <span className="px-1.5 py-0.5 bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 rounded text-xs font-bold">
              {validCount} mục
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 hidden sm:inline">Tùy chọn — ưu tiên hơn file kế hoạch</span>
          {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
        </div>
      </button>

      {isExpanded && (
        <div className="p-4 bg-gray-50 dark:bg-gray-950 border-t border-gray-100 dark:border-gray-800 space-y-3">
          <p className="text-xs text-gray-500 dark:text-gray-400 bg-violet-50 dark:bg-violet-900/20 rounded-lg p-2.5 border border-violet-100 dark:border-violet-800">
            💡 <strong>Hai chế độ khai báo:</strong><br/>
            • <strong>Theo tiết</strong>: Soạn giáo án cho từng tiết cụ thể (VD: Tiết 30, 31)<br/>
            • <strong>Theo bài</strong>: Soạn giáo án trọn vẹn cả bài, không chia tiết (VD: Bài 1: Tính đơn điệu và cực trị của hàm số)
          </p>

          {entries.map((entry, idx) => (
            <div key={idx} className={cn(
              "bg-white dark:bg-gray-900 rounded-xl border p-3 space-y-2",
              entry.loai === 'bai'
                ? "border-emerald-200 dark:border-emerald-800"
                : "border-gray-200 dark:border-gray-800"
            )}>
              <div className="flex items-center justify-between">
                <span className={cn(
                  "text-xs font-bold",
                  entry.loai === 'bai'
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-violet-600 dark:text-violet-400"
                )}>
                  {entry.loai === 'bai' ? `📖 Bài học #${idx + 1}` : `📋 Tiết học #${idx + 1}`}
                </span>
                <button
                  onClick={() => removeEntry(idx)}
                  className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors"
                  title="Xóa"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {entry.loai === 'tiet' ? (
                /* === CHẾ ĐỘ TIẾT HỌC === */
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-500">
                      Tiết học <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={entry.tiet}
                      onChange={(e) => updateEntry(idx, 'tiet', e.target.value)}
                      placeholder="VD: 30, 31"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 text-sm outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-500">Nội dung tiết học</label>
                    <input
                      type="text"
                      value={entry.noiDung}
                      onChange={(e) => updateEntry(idx, 'noiDung', e.target.value)}
                      placeholder="VD: Chạy cự ly ngắn 100m"
                      className={cn(
                        "w-full px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-violet-500",
                        entry.noiDung.trim()
                          ? "border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-900/10"
                          : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950"
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-500">Chủ đề</label>
                    <input
                      type="text"
                      value={entry.chuDe}
                      onChange={(e) => updateEntry(idx, 'chuDe', e.target.value)}
                      placeholder="VD: Điền kinh"
                      className={cn(
                        "w-full px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-violet-500",
                        entry.chuDe.trim()
                          ? "border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-900/10"
                          : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950"
                      )}
                    />
                  </div>
                </div>
              ) : (
                /* === CHẾ ĐỘ BÀI HỌC (trọn bài, không chia tiết) === */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs font-medium text-gray-500">
                      Tên bài <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={entry.tenBai}
                      onChange={(e) => updateEntry(idx, 'tenBai', e.target.value)}
                      placeholder="VD: Bài 1: Tính đơn điệu và cực trị của hàm số"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-500">Nội dung chi tiết (tùy chọn)</label>
                    <input
                      type="text"
                      value={entry.noiDung}
                      onChange={(e) => updateEntry(idx, 'noiDung', e.target.value)}
                      placeholder="VD: Khái niệm hàm số đơn điệu, cực trị"
                      className={cn(
                        "w-full px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-emerald-500",
                        entry.noiDung.trim()
                          ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/10"
                          : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950"
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-500">Chủ đề (tùy chọn)</label>
                    <input
                      type="text"
                      value={entry.chuDe}
                      onChange={(e) => updateEntry(idx, 'chuDe', e.target.value)}
                      placeholder="VD: Giải tích"
                      className={cn(
                        "w-full px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-emerald-500",
                        entry.chuDe.trim()
                          ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/10"
                          : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950"
                      )}
                    />
                  </div>
                </div>
              )}
            </div>
          ))}

          <div className="flex gap-2">
            <button
              onClick={() => addEntry('tiet')}
              className="flex-1 py-2.5 rounded-xl border-2 border-dashed border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 hover:text-violet-600 hover:border-violet-300 dark:hover:border-violet-700 transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Thêm tiết học
            </button>
            <button
              onClick={() => addEntry('bai')}
              className="flex-1 py-2.5 rounded-xl border-2 border-dashed border-emerald-200 dark:border-emerald-800 text-sm font-medium text-gray-500 hover:text-emerald-600 hover:border-emerald-400 dark:hover:border-emerald-700 transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Thêm bài học (trọn bài)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
