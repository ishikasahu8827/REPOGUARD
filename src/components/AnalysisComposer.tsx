import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileArchive, FolderOpen, Github, Loader2, Paperclip, Plus, X } from 'lucide-react';
import { formatBytes } from '../utils/format';

interface AnalysisComposerProps {
  isLoading: boolean;
  error: string | null;
  onClearError: () => void;
  onAnalyzeGithub: (url: string) => void;
  onAnalyzeZip: (file: File) => void;
  onAnalyzeSample: () => void;
}

export default function AnalysisComposer({
  isLoading,
  error,
  onClearError,
  onAnalyzeGithub,
  onAnalyzeZip,
  onAnalyzeSample,
}: AnalysisComposerProps) {
  const [repoUrl, setRepoUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    onClearError();
    setSelectedFile(file);
    setRepoUrl('');
    setMenuOpen(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleFilePicked(file);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;

    const trimmed = repoUrl.trim();
    if (trimmed) {
      onAnalyzeGithub(trimmed);
      return;
    }

    if (selectedFile) {
      onAnalyzeZip(selectedFile);
    }
  };

  const canSubmit = !isLoading && (selectedFile !== null || repoUrl.trim().length > 0);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
      className="min-h-[calc(100vh-3.5rem)] w-full flex flex-col items-center justify-center px-4 sm:px-6 pb-20"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed,application/octet-stream"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          e.target.value = '';
          handleFilePicked(picked);
        }}
      />

      <div className="w-full max-w-[700px] flex flex-col items-center">
        {/* Single clean name centered above the bar */}
        <h1 className="font-display text-[26px] sm:text-[30px] font-medium tracking-tight text-white mb-7 text-center select-none">
          repogaurd
        </h1>

        {/* ChatGPT-style single rounded dark input bar */}
        <form onSubmit={handleSubmit} className="w-full relative">
          <div
            className={`w-full flex items-center gap-2 bg-[#1C1C1E] border rounded-full pl-2.5 pr-2.5 h-14 transition-colors ${
              isDragging
                ? 'border-blue-500 bg-[#202430]'
                : 'border-white/[0.09] focus-within:border-white/[0.18]'
            }`}
          >
            {/* Left '+' Action Menu */}
            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Upload ZIP or open options"
                aria-expanded={menuOpen}
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-5 h-5 stroke-[1.8]" />
              </button>

              {menuOpen && (
                <div className="absolute left-0 top-12 w-60 bg-[#1C1C1E] border border-white/[0.12] rounded-2xl shadow-2xl py-1.5 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-zinc-200 hover:bg-white/[0.07] transition-colors text-left cursor-pointer"
                  >
                    <FileArchive className="w-4 h-4 text-zinc-400 shrink-0" />
                    <span>Upload project ZIP</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setSelectedFile(null);
                      setRepoUrl('https://github.com/gourishimundra11-sudo/MINDX07');
                      onClearError();
                      inputRef.current?.focus();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-zinc-200 hover:bg-white/[0.07] transition-colors text-left cursor-pointer"
                  >
                    <Github className="w-4 h-4 text-zinc-400 shrink-0" />
                    <span className="truncate">Try MINDX07 repo</span>
                  </button>

                  <div className="my-1.5 border-t border-white/[0.08]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onAnalyzeSample();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors text-left cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span>Try sample project</span>
                  </button>
                </div>
              )}
            </div>

            {/* Center Input OR Attached ZIP Display */}
            {selectedFile ? (
              <div className="flex-1 min-w-0 flex items-center gap-2.5 px-1">
                <FileArchive className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
                <span className="text-sm text-zinc-100 truncate">{selectedFile.name}</span>
                <span className="text-xs text-zinc-500 font-mono tabular-nums shrink-0">
                  {formatBytes(selectedFile.size)}
                </span>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setSelectedFile(null);
                    onClearError();
                  }}
                  aria-label="Remove attached ZIP"
                  className="p-1 text-zinc-400 hover:text-white rounded-full hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex-1 min-w-0">
                <label htmlFor="repogaurd-input" className="sr-only">
                  GitHub repository URL
                </label>
                <input
                  ref={inputRef}
                  id="repogaurd-input"
                  type="text"
                  value={repoUrl}
                  onChange={(e) => {
                    setRepoUrl(e.target.value);
                    if (selectedFile) setSelectedFile(null);
                    if (error) onClearError();
                  }}
                  placeholder="Paste GitHub URL or upload ZIP"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={isLoading}
                  className="w-full bg-transparent text-[15px] text-zinc-100 placeholder:text-zinc-400 focus:outline-none px-1"
                />
              </div>
            )}

            {/* Right Controls inside the Bar */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-zinc-300 hover:text-white hover:bg-white/[0.08] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                title="Upload project ZIP archive"
              >
                <Paperclip className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Upload ZIP</span>
              </button>

              <button
                type="submit"
                disabled={!canSubmit}
                aria-label="Analyse Project"
                title="Analyse Project"
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                  canSubmit
                    ? 'bg-blue-600 hover:bg-blue-500 text-white'
                    : 'bg-white/[0.08] text-zinc-500'
                }`}
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4 stroke-[2.2]" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-center text-xs text-red-400 px-2">
              {error}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
