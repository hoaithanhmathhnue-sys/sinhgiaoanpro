import React, { useRef } from 'react';
import { Upload, FileText, Check, AlertCircle } from 'lucide-react';
import { cn } from '../lib/utils';

interface FileUploaderProps {
  label: string;
  description: string;
  file: File | null;
  onFileSelect: (file: File) => void;
  required?: boolean;
}

export const FileUploader: React.FC<FileUploaderProps> = ({ label, description, file, onFileSelect, required }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div 
      onClick={() => inputRef.current?.click()}
      className={cn(
        "relative p-6 rounded-2xl border-2 border-dashed transition-all cursor-pointer group",
        file 
          ? "border-teal-500 bg-teal-50/50 dark:bg-teal-900/10" 
          : "border-gray-200 dark:border-gray-800 hover:border-teal-400 dark:hover:border-teal-700"
      )}
    >
      <input 
        type="file" 
        ref={inputRef} 
        className="hidden" 
        accept=".docx,.pdf,.png,.jpg,.jpeg,.webp"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) onFileSelect(selected);
        }}
      />
      
      <div className="flex items-center gap-4">
        <div className={cn(
          "w-12 h-12 rounded-xl flex items-center justify-center transition-colors",
          file ? "bg-teal-100 text-teal-600" : "bg-gray-100 dark:bg-gray-800 text-gray-400 group-hover:bg-teal-50 group-hover:text-teal-500"
        )}>
          {file ? <Check className="w-6 h-6" /> : <Upload className="w-6 h-6" />}
        </div>
        
        <div className="flex-1">
          <h4 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
            {label}
            {required && !file && <span className="text-red-500 text-xs font-normal">* Bắt buộc</span>}
          </h4>
          <p className="text-sm text-gray-500 dark:text-gray-400">{file ? file.name : description}</p>
        </div>

        {file && (
          <div className="text-teal-600">
            <FileText className="w-5 h-5" />
          </div>
        )}
      </div>
    </div>
  );
};
