import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Github,
  RotateCcw,
} from 'lucide-react';
import type { AnalysisRecord, PriorityLevel } from '../types/report';
import {
  downloadTextFile,
  formatBytes,
  formatExactBytes,
  formatTimestamp,
  isSafeGithubHref,
} from '../utils/format';

interface ReportViewProps {
  record: AnalysisRecord;
  onStartNew: () => void;
}

type ExportTab = 'markdown' | 'cli' | 'json';

function priorityMeta(level: PriorityLevel) {
  switch (level) {
    case 'high':
      return { label: 'High priority', className: 'text-red-400 font-semibold' };
    case 'medium':
      return { label: 'Medium priority', className: 'text-amber-400 font-semibold' };
    default:
      return { label: 'Low priority', className: 'text-slate-400 font-medium' };
  }
}

function statusMeta(status: AnalysisRecord['report']['status']) {
  switch (status) {
    case 'healthy':
      return { label: 'Ready for code review', className: 'text-emerald-400' };
    case 'incomplete':
      return { label: 'Incomplete folder', className: 'text-red-400' };
    default:
      return { label: 'Items need attention', className: 'text-amber-400' };
  }
}

function PathList({
  items,
  emptyLabel = 'None',
  initialLimit = 6,
}: {
  items: string[];
  emptyLabel?: string;
  initialLimit?: number;
}) {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) {
    return <span className="text-sm text-slate-400">{emptyLabel}</span>;
  }

  const visible = expanded ? items : items.slice(0, initialLimit);
  const hiddenCount = items.length - visible.length;

  return (
    <div className="space-y-1">
      <ul className="space-y-1">
        {visible.map((item) => (
          <li key={item} className="font-mono text-xs text-slate-300 break-all">
            {item}
          </li>
        ))}
      </ul>
      {items.length > initialLimit && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 pt-1 cursor-pointer"
        >
          {expanded ? (
            <>
              Show fewer <ChevronUp className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Show {hiddenCount} more <ChevronDown className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      )}
    </div>
  );
}

export default function ReportView({ record, onStartNew }: ReportViewProps) {
  const { report } = record;
  const [exportTab, setExportTab] = useState<ExportTab>('markdown');
  const [copied, setCopied] = useState(false);
  const [checkedReviewItems, setCheckedReviewItems] = useState<Record<number, boolean>>({});
  const [showAllOversized, setShowAllOversized] = useState(false);

  const statusInfo = statusMeta(report.status);
  const safeHref = isSafeGithubHref(record.sourceUrl) ? record.sourceUrl : undefined;

  const activeExportText =
    exportTab === 'markdown'
      ? report.exports.markdown
      : exportTab === 'cli'
        ? report.exports.cliText
        : JSON.stringify(report, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeExportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDownload = () => {
    const slug = report.projectName.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
    if (exportTab === 'markdown') {
      downloadTextFile(`${slug}-review-note.md`, report.exports.markdown, 'text/markdown;charset=utf-8');
    } else if (exportTab === 'cli') {
      downloadTextFile(`${slug}-repocheck.txt`, report.exports.cliText);
    } else {
      downloadTextFile(`${slug}-repocheck.json`, JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
    }
  };

  const toggleReviewItem = (index: number) => {
    setCheckedReviewItems((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  const committedEnvCount =
    report.envChecks.committedAndOnDisk.length + report.envChecks.committedOnly.length;

  const oversizedVisible = showAllOversized
    ? report.sizeChecks.overLimit
    : report.sizeChecks.overLimit.slice(0, 6);

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Conversational Prompt Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              {record.sourceType === 'github' && <Github className="w-3.5 h-3.5" aria-hidden="true" />}
              {record.sourceType === 'zip' && <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />}
              {record.sourceType === 'sample' && <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />}
              {record.sourceType === 'github'
                ? 'GitHub Repository'
                : record.sourceType === 'zip'
                  ? 'Uploaded ZIP Archive'
                  : 'Bundled Sample Folder'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Checked at {formatTimestamp(record.analyzedAt)}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${statusInfo.className}`}>{statusInfo.label}</span>
          </div>

          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-100 truncate">
              {report.projectName}
            </h1>
            {safeHref && (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-400 shrink-0"
                title="Open repository on GitHub"
              >
                GitHub <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
          <p className="text-sm text-slate-400 mt-1.5">{report.headline}</p>
        </div>

        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-200 bg-[#141416] border border-slate-700 hover:border-slate-600 hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Check Another Project
        </button>
      </div>

      {/* Key Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-800 border border-slate-800 rounded-xl overflow-hidden">
        <div className="bg-[#141416] p-4">
          <p className="text-xs text-slate-400">Root essentials</p>
          <p className="text-2xl font-bold text-slate-100 font-mono tabular-nums mt-1">
            {report.rootChecks.count}/{report.rootChecks.total}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">README, license, ignore</p>
        </div>
        <div className="bg-[#141416] p-4">
          <p className="text-xs text-slate-400">Regular files</p>
          <p className="text-2xl font-bold text-slate-100 font-mono tabular-nums mt-1">
            {report.sizeChecks.regularCount.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            {formatBytes(report.sizeChecks.totalBytes)} total
          </p>
        </div>
        <div className="bg-[#141416] p-4">
          <p className="text-xs text-slate-400">Automated tests</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              report.testChecks.detected ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {report.testChecks.detected ? report.testChecks.testFiles.length.toLocaleString() : '0'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {report.testChecks.detected ? 'Test file(s) found' : 'None detected'}
          </p>
        </div>
        <div className="bg-[#141416] p-4">
          <p className="text-xs text-slate-400">Files over 1 MiB</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              report.sizeChecks.overLimit.length > 0 ? 'text-amber-400' : 'text-slate-100'
            }`}
          >
            {report.sizeChecks.overLimit.length.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            Largest: {formatBytes(report.sizeChecks.largestBytes)}
          </p>
        </div>
      </div>

      {/* Section 1: What to Inspect First */}
      <section aria-labelledby="inspect-first-heading" className="space-y-4">
        <div>
          <h2 id="inspect-first-heading" className="text-base font-semibold text-slate-100">
            What to inspect first
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Ordered by impact on your review, backed by exact file paths from this scan.
          </p>
        </div>

        <ol className="divide-y divide-slate-800 bg-[#141416] border border-white/[0.08] rounded-xl overflow-hidden">
          {report.priorities.map((item, idx) => {
            const meta = priorityMeta(item.priority);
            return (
              <li key={`${item.category}-${idx}`} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                  <span className="font-mono text-slate-500 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <span className={meta.className}>{meta.label}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400">{item.category}</span>
                </div>

                <h3 className="text-base font-semibold text-slate-100">{item.title}</h3>

                <p className="text-sm text-slate-300 leading-relaxed">{item.whyItMatters}</p>

                <p className="text-sm text-slate-200">
                  <span className="font-semibold text-slate-100">Next step: </span>
                  {item.nextStep}
                </p>

                {item.evidence.length > 0 && (
                  <div className="pt-1.5">
                    <p className="text-xs font-medium text-slate-500 mb-1">Evidence</p>
                    <ul className="space-y-1">
                      {item.evidence.map((ev) => (
                        <li key={ev} className="font-mono text-xs text-slate-300 break-all">
                          {ev}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* Section 2: Detailed Findings Table */}
      <section aria-labelledby="detailed-findings-heading" className="space-y-4">
        <div>
          <h2 id="detailed-findings-heading" className="text-base font-semibold text-slate-100">
            Repository inspection breakdown
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Direct findings for documentation, licensing, environment files, tests, and file sizes.
          </p>
        </div>

        <div className="bg-[#141416] border border-white/[0.08] rounded-xl divide-y divide-slate-800">
          {/* README & Setup */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">README & setup instructions</h3>
              <p className="text-xs text-slate-400 mt-1">
                Top-level entry docs and build manifests
              </p>
            </div>
            <div className="md:col-span-8 space-y-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-slate-300">Root README</span>
                {report.rootChecks.readme ? (
                  <span className="font-mono text-xs font-medium text-emerald-400">
                    Found ({report.rootChecks.readme})
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-red-400">Missing</span>
                )}
              </div>

              {report.rootChecks.readme && (
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-slate-300">Setup headings or commands</span>
                  <span
                    className={`text-xs font-medium ${
                      report.setupChecks.readmeHasSetupSignals ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {report.setupChecks.readmeHasSetupSignals
                      ? report.setupChecks.readmeSetupHeadings.length > 0
                        ? `Detected (${report.setupChecks.readmeSetupHeadings.slice(0, 3).join(', ')})`
                        : 'Command blocks detected'
                      : 'Not clearly detected in README'}
                  </span>
                </div>
              )}

              {report.setupChecks.manifests.length > 0 && (
                <div className="pt-2 border-t border-slate-800/80">
                  <p className="text-xs font-medium text-slate-400 mb-1.5">
                    Detected dependency & build manifests ({report.setupChecks.manifests.length})
                  </p>
                  <PathList items={report.setupChecks.manifests} />
                </div>
              )}

              {report.setupChecks.nestedReadmes.length > 0 && (
                <div className="pt-2 border-t border-slate-800/80">
                  <p className="text-xs font-medium text-slate-400 mb-1.5">
                    Nested README files ({report.setupChecks.nestedReadmes.length})
                  </p>
                  <PathList items={report.setupChecks.nestedReadmes} />
                </div>
              )}
            </div>
          </div>

          {/* License & .gitignore */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">License & ignore file</h3>
              <p className="text-xs text-slate-400 mt-1">
                Checks LICENSE, LICENCE, COPYING (case-insensitive) and .gitignore
              </p>
            </div>
            <div className="md:col-span-8 space-y-2.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-slate-300">License file</span>
                {report.rootChecks.license ? (
                  <span className="font-mono text-xs font-medium text-emerald-400">
                    Found ({report.rootChecks.license})
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-400">Missing</span>
                )}
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-slate-300">.gitignore</span>
                {report.rootChecks.gitignore ? (
                  <span className="font-mono text-xs font-medium text-emerald-400">
                    Found ({report.rootChecks.gitignore})
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-400">Missing</span>
                )}
              </div>
            </div>
          </div>

          {/* Environment Files */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">Environment files</h3>
              <p className="text-xs text-slate-400 mt-1">
                Checks filenames only — never opens or reads .env contents
              </p>
            </div>
            <div className="md:col-span-8 space-y-3 text-sm">
              {!report.envChecks.gitAvailable && report.envChecks.gitNote && (
                <p className="text-xs text-slate-400">{report.envChecks.gitNote}</p>
              )}

              {report.envChecks.gitAvailable && (
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-slate-300">Committed in Git HEAD</span>
                  <span
                    className={`text-xs font-mono tabular-nums font-semibold ${
                      committedEnvCount > 0 ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    {committedEnvCount === 0 ? 'None' : `${committedEnvCount} file(s)`}
                  </span>
                </div>
              )}

              {report.envChecks.committedAndOnDisk.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-red-400 mb-1">Committed and on disk</p>
                  <PathList items={report.envChecks.committedAndOnDisk} />
                </div>
              )}

              {report.envChecks.committedOnly.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-red-400 mb-1">Committed in HEAD only</p>
                  <PathList items={report.envChecks.committedOnly} />
                </div>
              )}

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-slate-300">On disk only</span>
                <span
                  className={`text-xs font-mono tabular-nums font-semibold ${
                    report.envChecks.onDiskOnly.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {report.envChecks.onDiskOnly.length === 0
                    ? 'None'
                    : `${report.envChecks.onDiskOnly.length} file(s)`}
                </span>
              </div>

              {report.envChecks.onDiskOnly.length > 0 && (
                <PathList items={report.envChecks.onDiskOnly} />
              )}

              {report.envChecks.templates.length > 0 && (
                <div className="pt-2 border-t border-slate-800/80">
                  <p className="text-xs font-medium text-slate-400 mb-1">
                    Safe example templates ({report.envChecks.templates.length})
                  </p>
                  <PathList items={report.envChecks.templates} />
                </div>
              )}
            </div>
          </div>

          {/* Automated Tests */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">Automated tests</h3>
              <p className="text-xs text-slate-400 mt-1">
                Scans test folders, naming conventions, and runner configs
              </p>
            </div>
            <div className="md:col-span-8 space-y-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-slate-300">Test suite presence</span>
                <span
                  className={`text-xs font-semibold ${
                    report.testChecks.detected ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {report.testChecks.detected
                    ? `Detected (${report.testChecks.testFiles.length} test file(s))`
                    : 'No test files detected'}
                </span>
              </div>

              {report.testChecks.testDirs.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-1">Test folders</p>
                  <PathList items={report.testChecks.testDirs} />
                </div>
              )}

              {report.testChecks.testFiles.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-1">Test files</p>
                  <PathList items={report.testChecks.testFiles} />
                </div>
              )}

              {report.testChecks.testConfigs.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-1">Test configurations</p>
                  <PathList items={report.testChecks.testConfigs} />
                </div>
              )}
            </div>
          </div>

          {/* Files Deserving Attention */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">Files deserving attention</h3>
              <p className="text-xs text-slate-400 mt-1">
                Files over 1 MiB and 0-byte empty files (regular files only)
              </p>
            </div>
            <div className="md:col-span-8 space-y-4 text-sm">
              <div>
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-slate-300">Oversized files (&gt; 1 MiB)</span>
                  <span className="font-mono text-xs tabular-nums text-slate-300">
                    {report.sizeChecks.overLimit.length}
                  </span>
                </div>
                {report.sizeChecks.overLimit.length === 0 ? (
                  <p className="text-xs text-slate-400">None — all regular files are under 1 MiB.</p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#0B0F17]/60">
                      {oversizedVisible.map((file) => (
                        <div
                          key={file.path}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                        >
                          <span className="font-mono text-slate-200 break-all">{file.path}</span>
                          <span className="font-mono tabular-nums text-amber-400 whitespace-nowrap shrink-0">
                            {formatBytes(file.bytes)} ({formatExactBytes(file.bytes)})
                          </span>
                        </div>
                      ))}
                    </div>
                    {report.sizeChecks.overLimit.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setShowAllOversized((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        {showAllOversized
                          ? 'Show fewer'
                          : `Show ${report.sizeChecks.overLimit.length - 6} more oversized files`}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-800/80">
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-slate-300">Empty files (0 bytes)</span>
                  <span className="font-mono text-xs tabular-nums text-slate-300">
                    {report.sizeChecks.emptyFiles.length}
                  </span>
                </div>
                <PathList
                  items={report.sizeChecks.emptyFiles}
                  emptyLabel="None — no 0-byte files detected."
                />
              </div>
            </div>
          </div>

          {/* Scan Coverage */}
          <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <h3 className="text-sm font-semibold text-slate-100">Scan coverage & limits</h3>
              <p className="text-xs text-slate-400 mt-1">
                What was opened, intentionally skipped, or unreadable
              </p>
            </div>
            <div className="md:col-span-8 space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
                <span>Folders opened: {report.coverage.foldersRead.toLocaleString()}</span>
                <span aria-hidden="true">·</span>
                <span>Max depth: {report.coverage.maxDepthSeen}</span>
                <span aria-hidden="true">·</span>
                <span>Read problems: {report.coverage.problems.length}</span>
              </div>

              {report.coverage.ignoredFolders.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-1">
                    Skipped build/vendor folders ({report.coverage.ignoredFolders.length})
                  </p>
                  <PathList items={report.coverage.ignoredFolders} />
                </div>
              )}

              {report.coverage.skippedLinks.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-amber-400 mb-1">
                    Skipped symlinks / mapped folders ({report.coverage.skippedLinks.length})
                  </p>
                  <PathList items={report.coverage.skippedLinks} />
                </div>
              )}

              {report.coverage.problems.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-red-400 mb-1">Read problems</p>
                  <ul className="space-y-1">
                    {report.coverage.problems.map((prob) => (
                      <li key={`${prob.path}-${prob.operation}`} className="font-mono text-xs text-red-300">
                        {prob.path}: {prob.operation} ({prob.reason})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: What This Scan Establishes vs. What Still Requires Human Review */}
      <section aria-labelledby="boundaries-heading" className="space-y-4">
        <div>
          <h2 id="boundaries-heading" className="text-base font-semibold text-slate-100">
            Scope of automated check vs. human review
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Clear boundary between facts verified from files and decisions that still require a reviewer.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          <div className="bg-[#121826] border border-slate-800 rounded-xl p-5 flex flex-col">
            <h3 className="text-sm font-semibold text-slate-100 mb-3">
              Established by this scan
            </h3>
            <ul className="space-y-2.5 text-sm text-slate-300 leading-relaxed">
              {report.established.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="font-mono text-xs text-emerald-400 mt-0.5 shrink-0">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-[#121826] border border-slate-800 rounded-xl p-5 flex flex-col">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Still requires human review
              </h3>
              <span className="text-xs text-slate-400 tabular-nums">
                {Object.values(checkedReviewItems).filter(Boolean).length}/{report.humanReview.length} checked
              </span>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-300 leading-relaxed">
              {report.humanReview.map((item, idx) => {
                const isChecked = Boolean(checkedReviewItems[idx]);
                return (
                  <li key={idx}>
                    <label className="flex items-start gap-2.5 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleReviewItem(idx)}
                        className="mt-1 h-4 w-4 rounded border-slate-700 bg-[#0B0F17] accent-blue-500 cursor-pointer shrink-0"
                      />
                      <span className={isChecked ? 'line-through text-slate-500' : 'text-slate-300'}>
                        {item}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* Section 4: Shareable Review Note & CLI Export */}
      <section aria-labelledby="export-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 id="export-heading" className="text-base font-semibold text-slate-100">
              Share review note or CLI report
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Copy directly into a pull request comment, message a teammate, or save locally.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-200 bg-[#121826] border border-slate-700 hover:border-slate-600 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? (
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
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
          </div>
        </div>

        <div className="bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center gap-1 px-4 py-2.5 bg-[#0E1420] border-b border-slate-800">
            <button
              type="button"
              onClick={() => setExportTab('markdown')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                exportTab === 'markdown'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Markdown Review Note
            </button>
            <button
              type="button"
              onClick={() => setExportTab('cli')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                exportTab === 'cli'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              CLI Text Report
            </button>
            <button
              type="button"
              onClick={() => setExportTab('json')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                exportTab === 'json'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              JSON Output
            </button>
          </div>

          <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed max-h-96 bg-[#0B0F17]/50">
            {activeExportText}
          </pre>
        </div>
      </section>
    </div>
  );
}
