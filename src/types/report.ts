export type PriorityLevel = 'high' | 'medium' | 'low';

export interface PriorityItem {
  priority: PriorityLevel;
  category: string;
  title: string;
  whyItMatters: string;
  nextStep: string;
  evidence: string[];
}

export interface OversizedFile {
  path: string;
  bytes: number;
}

export interface ScanProblem {
  path: string;
  operation: string;
  reason: string;
}

export interface RepoReport {
  projectName: string;
  status: 'healthy' | 'attention' | 'incomplete';
  headline: string;
  summaryLine: string;
  priorities: PriorityItem[];
  rootChecks: {
    count: number;
    total: number;
    readme: string | null;
    license: string | null;
    gitignore: string | null;
  };
  setupChecks: {
    readmeHasSetupSignals: boolean;
    readmeSetupHeadings: string[];
    readmeHasCommands: boolean;
    nestedReadmes: string[];
    manifests: string[];
    setupDocs: string[];
  };
  testChecks: {
    detected: boolean;
    testDirs: string[];
    testFiles: string[];
    testConfigs: string[];
  };
  sizeChecks: {
    candidates: number;
    regularCount: number;
    largestBytes: number;
    totalBytes: number;
    overLimit: OversizedFile[];
    emptyFiles: string[];
  };
  envChecks: {
    gitAvailable: boolean;
    gitNote: string | null;
    committedAndOnDisk: string[];
    committedOnly: string[];
    onDiskOnly: string[];
    templates: string[];
  };
  coverage: {
    foldersRead: number;
    maxDepthSeen: number;
    ignoredFolders: string[];
    skippedLinks: string[];
    skippedSpecial: string[];
    problems: ScanProblem[];
  };
  established: string[];
  humanReview: string[];
  exports: {
    cliText: string;
    markdown: string;
  };
}

export interface AnalysisRecord {
  id: string;
  sourceType: 'github' | 'zip' | 'sample';
  sourceLabel: string;
  sourceUrl?: string;
  analyzedAt: string;
  report: RepoReport;
}
