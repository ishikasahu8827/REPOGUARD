import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  FileArchive,
  FolderOpen,
  Github,
  LogIn,
  LogOut,
  PanelLeft,
  Plus,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import AnalysisComposer from './components/AnalysisComposer';
import AuthModal from './components/AuthModal';
import CliGuideView from './components/CliGuideView';
import ReportView from './components/ReportView';
import { parseGithubUrlFlexible } from './lib/analyzer';
import {
  scanGithubInBrowser,
  scanSampleInBrowser,
  scanZipInBrowser,
} from './lib/clientScanner';
import { auth, trackScanEvent } from './lib/firebase';
import {
  clearUserScans,
  deleteUserScan,
  saveUserScan,
  subscribeUserScans,
} from './lib/scanStore';
import type { AnalysisRecord } from './types/report';
import { formatTimestamp } from './utils/format';

type ActiveView = 'assistant' | 'cli';

const STORAGE_KEY = 'mindx07_recent_checks_v1';
const MAX_HISTORY = 12;

function loadHistory(): AnalysisRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function saveHistory(records: AnalysisRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_HISTORY)));
  } catch {
    // Ignore storage quota errors
  }
}

function getUserInitial(user: User): string {
  const source = user.displayName || user.email || 'U';
  return source.trim().charAt(0).toUpperCase();
}

async function tryParseJson(response: Response): Promise<Record<string, unknown> | null> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-20 space-y-6" aria-busy="true">
      <div className="space-y-2">
        <p className="text-xs font-medium text-blue-400">Analysing project</p>
        <h2 className="text-lg font-medium text-zinc-100 truncate">{label}</h2>
        <p className="text-sm text-zinc-500">
          Checking documentation, tests, environment filenames, and file sizes...
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-24 bg-[#141416] border border-white/[0.08] rounded-xl p-4 animate-pulse"
          >
            <div className="h-3 w-20 bg-zinc-800 rounded mb-3" />
            <div className="h-6 w-12 bg-zinc-800 rounded" />
          </div>
        ))}
      </div>

      <div className="bg-[#141416] border border-white/[0.08] rounded-xl p-5 space-y-4 animate-pulse">
        <div className="h-4 w-44 bg-zinc-800 rounded" />
        <div className="h-3 w-full bg-zinc-900 rounded" />
        <div className="h-3 w-5/6 bg-zinc-900 rounded" />
        <div className="h-3 w-2/3 bg-zinc-900 rounded" />
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<ActiveView>('assistant');
  const [user, setUser] = useState<User | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [history, setHistory] = useState<AnalysisRecord[]>(() => loadHistory());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  const closeMobileDrawer = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setDrawerOpen(false);
    }
  };

  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const activeRecord = history.find((item) => item.id === activeId) ?? null;

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    if (accountMenuOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [accountMenuOpen]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setSyncNotice(null);
      if (!nextUser) {
        setHistory(loadHistory());
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = subscribeUserScans(
      user.uid,
      (cloudRecords) => {
        setSyncNotice(null);
        setHistory((prev) => {
          if (cloudRecords.length > 0) return cloudRecords;
          return prev;
        });
      },
      (notice) => {
        setSyncNotice(notice);
      },
    );
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user) {
      saveHistory(history);
    }
  }, [history, user]);

  const handleSignOut = async () => {
    setAuthBusy(true);
    setSyncNotice(null);
    setAccountMenuOpen(false);
    try {
      await signOut(auth);
      setActiveId(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const recordResult = (payload: Omit<AnalysisRecord, 'id'>) => {
    const next: AnalysisRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...payload,
    };
    setHistory((prev) => [next, ...prev.filter((r) => r.id !== next.id)].slice(0, MAX_HISTORY));
    setActiveId(next.id);
    setView('assistant');
    closeMobileDrawer();

    void trackScanEvent('analyze_repo', {
      source_type: next.sourceType,
      status: next.report.status,
      root_checks: next.report.rootChecks.count,
      has_tests: next.report.testChecks.detected,
    });

    if (user) {
      saveUserScan(user.uid, next).catch(() => {
        setSyncNotice('Saved locally — check Firestore rules to enable cloud sync.');
      });
    }
  };

  const handleAnalyzeGithub = async (url: string) => {
    setError(null);
    try {
      parseGithubUrlFlexible(url);
    } catch (validationErr) {
      setError(
        validationErr instanceof Error
          ? validationErr.message
          : 'Please paste a valid GitHub repository URL.',
      );
      return;
    }

    setIsLoading(true);
    setLoadingLabel(url);
    setActiveId(null);

    try {
      let usedServer = false;
      try {
        const response = await fetch('/api/analyze/github', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        const data = await tryParseJson(response);
        if (response.ok && data && data.report) {
          recordResult(data as Omit<AnalysisRecord, 'id'>);
          usedServer = true;
        } else if (data && typeof data.error === 'string' && response.status < 500) {
          // Real server-side 4xx error (e.g. private or non-existent repo)
          setError(data.error);
          usedServer = true;
        }
      } catch {
        // Fall through to browser-side scanner
      }

      if (!usedServer) {
        const fallbackResult = await scanGithubInBrowser(url);
        recordResult(fallbackResult);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not analyse that GitHub repository. Make sure it is public or try uploading a ZIP.',
      );
    } finally {
      setIsLoading(false);
      setLoadingLabel('');
    }
  };

  const handleAnalyzeZip = async (file: File) => {
    setError(null);
    setIsLoading(true);
    setLoadingLabel(file.name);
    setActiveId(null);

    try {
      let usedServer = false;
      try {
        const formData = new FormData();
        formData.append('file', file);
        const response = await fetch('/api/analyze/zip', {
          method: 'POST',
          body: formData,
        });
        const data = await tryParseJson(response);
        if (response.ok && data && data.report) {
          recordResult(data as Omit<AnalysisRecord, 'id'>);
          usedServer = true;
        }
      } catch {
        // Fall through to browser-side JSZip scanner
      }

      if (!usedServer) {
        const fallbackResult = await scanZipInBrowser(file);
        recordResult(fallbackResult);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read that ZIP archive. Make sure it is a valid .zip file.',
      );
    } finally {
      setIsLoading(false);
      setLoadingLabel('');
    }
  };

  const handleAnalyzeSample = async () => {
    setError(null);
    setIsLoading(true);
    setLoadingLabel('Sample project');
    setActiveId(null);
    setView('assistant');
    closeMobileDrawer();

    try {
      let usedServer = false;
      try {
        const response = await fetch('/api/analyze/sample', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sample: 'good' }),
        });
        const data = await tryParseJson(response);
        if (response.ok && data && data.report) {
          recordResult(data as Omit<AnalysisRecord, 'id'>);
          usedServer = true;
        }
      } catch {
        // Fall through to bundled sample scanner
      }

      if (!usedServer) {
        recordResult(scanSampleInBrowser());
      }
    } catch {
      setError('Could not run the sample check.');
    } finally {
      setIsLoading(false);
      setLoadingLabel('');
    }
  };

  const handleNewCheck = () => {
    setActiveId(null);
    setView('assistant');
    setError(null);
    closeMobileDrawer();
  };

  const handleDeleteRecord = (id: string) => {
    setHistory((prev) => prev.filter((r) => r.id !== id));
    if (activeId === id) setActiveId(null);
    if (user) {
      deleteUserScan(user.uid, id).catch(() => undefined);
    }
  };

  const handleClearHistory = () => {
    const idsToDelete = history.map((item) => item.id);
    setHistory([]);
    setActiveId(null);
    if (user) {
      clearUserScans(user.uid, idsToDelete).catch(() => undefined);
    }
  };

  const sidebarPanel = (
    <aside className="w-64 max-w-[85vw] bg-[#0E0E10] border-r border-white/[0.08] h-full flex flex-col">
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={handleNewCheck}
          className="font-display text-sm font-semibold text-white cursor-pointer"
        >
          repogaurd
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close history sidebar"
          className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-white/[0.08] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={handleNewCheck}
          className="w-full inline-flex items-center gap-2 px-3 py-2 text-sm text-zinc-200 hover:text-white bg-white/[0.05] hover:bg-white/[0.09] rounded-lg transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New check
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-6">
        <div>
          <div className="flex items-center justify-between px-2 mb-2">
            <h2 className="text-xs font-medium text-zinc-500">
              {user ? 'Synced checks' : 'Recent checks'}
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-xs text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="px-2 text-xs text-zinc-600">No checks yet.</p>
          ) : (
            <ul className="space-y-1">
              {history.map((item) => {
                const isActive = view === 'assistant' && activeId === item.id;
                return (
                  <li key={item.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(item.id);
                        setView('assistant');
                        setError(null);
                        closeMobileDrawer();
                      }}
                      className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {item.sourceType === 'github' && (
                          <Github className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        )}
                        {item.sourceType === 'zip' && (
                          <FileArchive className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        )}
                        {item.sourceType === 'sample' && (
                          <FolderOpen className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        )}
                        <span className="text-xs font-medium truncate">
                          {item.report.projectName}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5 pl-5.5 tabular-nums truncate">
                        {item.report.rootChecks.count}/3 root · {formatTimestamp(item.analyzedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecord(item.id)}
                      aria-label={`Remove ${item.report.projectName}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 text-zinc-500 hover:text-red-400 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <h2 className="px-2 mb-2 text-xs font-medium text-zinc-500">Sample</h2>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleAnalyzeSample}
            className="w-full text-left px-2.5 py-2 text-xs text-zinc-300 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <FolderOpen className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="truncate">Try sample project</span>
          </button>
        </div>
      </div>

      <div className="p-3 border-t border-white/[0.08] space-y-2 shrink-0">
        {syncNotice && (
          <p className="px-2 text-[11px] text-amber-400 leading-snug">{syncNotice}</p>
        )}

        {user ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-200 truncate">
                {user.displayName || user.email || 'Signed in'}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                Synced with Firebase
              </p>
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              closeMobileDrawer();
              setAuthModalOpen(true);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-zinc-300 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5 text-zinc-400" />
            <span>Log in (Gmail or Email)</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setView('cli');
            closeMobileDrawer();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
        >
          <Terminal className="w-3.5 h-3.5" />
          CLI Reference
        </button>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen flex bg-black text-zinc-100">
      {/* Desktop Docked History Sidebar (Open by Default) */}
      {drawerOpen && (
        <div className="hidden md:block shrink-0 sticky top-0 h-screen z-30">
          {sidebarPanel}
        </div>
      )}

      {/* Mobile Overlay History Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="h-full shadow-2xl">{sidebarPanel}</div>
          <button
            type="button"
            aria-label="Close overlay"
            onClick={() => setDrawerOpen(false)}
            className="flex-1 bg-black/70"
          />
        </div>
      )}

      {/* Right Column: Top Header + Main Content */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-30 h-14 bg-black/90 backdrop-blur-xs px-4 sm:px-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            aria-label={drawerOpen ? 'Hide history sidebar' : 'Show history sidebar'}
            aria-expanded={drawerOpen}
            className="p-2 text-zinc-400 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
          >
            <PanelLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2.5 shrink-0">
            {(activeRecord || view === 'cli') && (
              <button
                type="button"
                onClick={handleNewCheck}
                className="text-xs font-medium text-zinc-300 hover:text-white px-3.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New check
              </button>
            )}

            {user ? (
              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-label="Account menu"
                  className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-[#1C1C1E] border border-white/[0.1] hover:border-white/[0.2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {getUserInitial(user)}
                  </span>
                  <span className="text-xs font-medium text-zinc-200 max-w-[140px] truncate hidden sm:inline">
                    {user.displayName || user.email}
                  </span>
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 top-11 w-60 bg-[#1C1C1E] border border-white/[0.12] rounded-2xl shadow-2xl py-2 z-40">
                    <div className="px-3.5 py-2 border-b border-white/[0.08]">
                      <p className="text-xs font-medium text-white truncate">
                        {user.displayName || 'Account'}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">{user.email}</p>
                    </div>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handleSignOut}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors text-left cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-1.5 text-xs font-semibold text-black bg-white hover:bg-zinc-200 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Log in
              </button>
            )}
          </div>
        </header>

        {/* Login Modal (Gmail & Email/Password) */}
        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />

        {/* Main Content */}
        <main className="flex-1 min-w-0">
          {view === 'cli' ? (
            <CliGuideView onBackToAssistant={() => setView('assistant')} />
          ) : isLoading ? (
            <LoadingState label={loadingLabel} />
          ) : activeRecord ? (
            <ReportView record={activeRecord} onStartNew={handleNewCheck} />
          ) : (
            <AnalysisComposer
              isLoading={isLoading}
              error={error}
              onClearError={() => setError(null)}
              onAnalyzeGithub={handleAnalyzeGithub}
              onAnalyzeZip={handleAnalyzeZip}
              onAnalyzeSample={handleAnalyzeSample}
            />
          )}
        </main>
      </div>
    </div>
  );
}
