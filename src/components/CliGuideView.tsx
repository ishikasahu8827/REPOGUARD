import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';

const CLI_EXAMPLES = [
  {
    title: 'Standard first-pass report',
    description: 'Prints prioritized findings, root checks, tests, sizes, .env paths, and human review checklist.',
    command: 'python3 repocheck/repocheck.py repocheck/samples/good',
  },
  {
    title: 'Full path listing without truncation',
    description: 'Preserves the original --full flag to display every matched file path beyond the first 10.',
    command: 'python3 repocheck/repocheck.py repocheck/samples/messy --full',
  },
  {
    title: 'Paste-ready Markdown review comment',
    description: 'Generates a formatted review note ready to paste into GitHub pull requests or team chat.',
    command: 'python3 repocheck/repocheck.py repocheck/samples/bad --markdown',
  },
  {
    title: 'Machine-readable JSON output',
    description: 'Outputs structured JSON for scripts, CI checks, or the web backend.',
    command: 'python3 repocheck/repocheck.py repocheck/samples/good --json',
  },
  {
    title: 'Run the Python unit test suite',
    description: 'Verifies all DEVLOG regression fixes, test detection, CLI flags, and safe ZIP extraction.',
    command: 'python3 -B -m unittest discover -s repocheck/tests -v',
  },
];

const UPGRADE_NOTES = [
  {
    title: 'Fixed empty-folder crash (DEVLOG 26 Oct)',
    detail: 'Empty project directories no longer fail on max() and now return a clear Incomplete Folder finding.',
  },
  {
    title: 'Fixed lowercase & UK license detection (DEVLOG 6 Nov)',
    detail: 'Root license detection now matches LICENSE, LICENCE, COPYING, and common extensions case-insensitively.',
  },
  {
    title: 'Fixed file-count accuracy (DEVLOG 9 Nov)',
    detail: 'Size statistics now count regular files only instead of including directory entries, while skipped symlinks are surfaced clearly in coverage.',
  },
  {
    title: 'Added Inspect First queue, test detection, and Markdown export (IDEAS.md)',
    detail: 'Reviewers see ranked action items first, automated test presence, README setup signals, and a copyable PR review checklist.',
  },
];

export default function CliGuideView({ onBackToAssistant }: { onBackToAssistant: () => void }) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const copyCommand = async (cmd: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // Ignore if clipboard unavailable
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <p className="text-xs font-medium text-slate-400 mb-2">
            Python 3.10+ · Original CLI preserved & upgraded
          </p>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-100">
            Command-Line Reference
          </h1>
          <p className="text-sm text-slate-400 mt-2 max-w-xl">
            repogaurd runs the upgraded Python engine directly behind the scenes. You can also run the exact same checks locally from your terminal.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToAssistant}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Back to Assistant
        </button>
      </div>

      {/* CLI Commands */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-100">Terminal usage</h2>
        <div className="divide-y divide-slate-800 bg-[#141416] border border-white/[0.08] rounded-xl overflow-hidden">
          {CLI_EXAMPLES.map((item, idx) => (
            <div key={item.title} className="p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">{item.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyCommand(item.command, idx)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 hover:border-slate-600 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedIdx === idx ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800/80 text-slate-200 rounded-lg overflow-x-auto">
                <Terminal className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <code className="text-xs font-mono whitespace-nowrap">{item.command}</code>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Upgraded Modules & Bug Fixes */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-100">
          Upgrades made to the codebase
        </h2>
        <div className="bg-[#141416] border border-white/[0.08] rounded-xl divide-y divide-slate-800">
          {UPGRADE_NOTES.map((note) => (
            <div key={note.title} className="p-5">
              <h3 className="text-sm font-semibold text-slate-100">{note.title}</h3>
              <p className="text-sm text-slate-400 mt-1 leading-relaxed">{note.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Exit Codes */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-100">Exit codes</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-slate-800 border border-slate-800 rounded-xl overflow-hidden">
          <div className="bg-[#141416] p-4">
            <p className="font-mono text-sm font-semibold text-slate-100">Exit 0</p>
            <p className="text-xs text-slate-400 mt-1">Scan completed with no read errors</p>
          </div>
          <div className="bg-[#141416] p-4">
            <p className="font-mono text-sm font-semibold text-slate-100">Exit 1</p>
            <p className="text-xs text-slate-400 mt-1">Read or permission problem encountered</p>
          </div>
          <div className="bg-[#141416] p-4">
            <p className="font-mono text-sm font-semibold text-slate-100">Exit 2</p>
            <p className="text-xs text-slate-400 mt-1">Invalid argument or missing folder path</p>
          </div>
        </div>
      </section>
    </div>
  );
}
