import type { AnalysisRecord } from '../types/report';
import {
  analyzeVirtualFiles,
  analyzeZipBuffer,
  parseGithubUrlFlexible,
  type VirtualEntry,
} from './analyzer';

export async function scanZipInBrowser(file: File): Promise<Omit<AnalysisRecord, 'id'>> {
  const buffer = await file.arrayBuffer();
  const displayName = file.name.replace(/\.zip$/i, '') || 'uploaded-project';
  const report = await analyzeZipBuffer(buffer, displayName);
  return {
    sourceType: 'zip',
    sourceLabel: file.name,
    analyzedAt: new Date().toISOString(),
    report,
  };
}

export async function scanGithubInBrowser(rawUrl: string): Promise<Omit<AnalysisRecord, 'id'>> {
  const parsed = parseGithubUrlFlexible(rawUrl);

  const repoMetaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
    { headers: { Accept: 'application/vnd.github+json' } },
  );

  if (repoMetaRes.status === 404) {
    throw new Error(
      'Repository not found. Make sure the GitHub URL is spelled correctly and the repository is public.',
    );
  }
  if (repoMetaRes.status === 403) {
    throw new Error(
      'GitHub public API rate limit reached from this browser. Upload the repository ZIP archive instead.',
    );
  }
  if (!repoMetaRes.ok) {
    throw new Error('Could not reach GitHub for this repository. Try uploading a ZIP archive.');
  }

  const repoMeta = (await repoMetaRes.json()) as { default_branch?: string };
  const branch = repoMeta.default_branch || 'main';

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: { Accept: 'application/vnd.github+json' } },
  );

  if (!treeRes.ok) {
    throw new Error('Could not read the repository file list from GitHub.');
  }

  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  };

  const entries: VirtualEntry[] = [];
  const committedEnvPaths: string[] = [];
  let rootReadmePath: string | null = null;

  for (const node of treeData.tree ?? []) {
    if (!node.path) continue;
    const isDir = node.type === 'tree';
    entries.push({
      path: node.path,
      size: typeof node.size === 'number' ? node.size : 0,
      isDir,
    });
    if (!isDir) {
      const lowerName = node.path.split('/').pop()?.toLowerCase() ?? '';
      if (lowerName === '.env' || lowerName.startsWith('.env.')) {
        committedEnvPaths.push(node.path);
      }
      if (
        !node.path.includes('/') &&
        !rootReadmePath &&
        ['readme.md', 'readme', 'readme.rst', 'readme.txt', 'readme.adoc', 'readme.markdown'].includes(
          lowerName,
        )
      ) {
        rootReadmePath = node.path;
      }
    }
  }

  let readmeText: string | null = null;
  if (rootReadmePath) {
    try {
      const rawReadmeRes = await fetch(
        `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodeURIComponent(branch)}/${encodeURIComponent(rootReadmePath)}`,
      );
      if (rawReadmeRes.ok) {
        readmeText = (await rawReadmeRes.text()).slice(0, 32 * 1024);
      }
    } catch {
      readmeText = null;
    }
  }

  const report = analyzeVirtualFiles({
    projectName: `${parsed.owner}/${parsed.repo}`,
    entries,
    readmeText,
    gitAvailable: true,
    gitNote: null,
    committedEnvPaths,
  });

  return {
    sourceType: 'github',
    sourceLabel: `${parsed.owner}/${parsed.repo}`,
    sourceUrl: parsed.webUrl,
    analyzedAt: new Date().toISOString(),
    report,
  };
}

export function scanSampleInBrowser(): Omit<AnalysisRecord, 'id'> {
  const sampleReadme = `# Room Booking Service

A lightweight room booking utility for campus study rooms.

## Installation

\`\`\`bash
python3 -m venv .venv
pip install -r requirements.txt
\`\`\`

## Running Tests

\`\`\`bash
python3 -m unittest discover -s tests
\`\`\`
`;

  const report = analyzeVirtualFiles({
    projectName: 'samples/good (Room Booking Service)',
    entries: [
      { path: 'README.md', size: sampleReadme.length, isDir: false },
      { path: 'licence', size: 61, isDir: false },
      { path: '.gitignore', size: 32, isDir: false },
      { path: '.env.example', size: 42, isDir: false },
      { path: 'requirements.txt', size: 14, isDir: false },
      { path: 'src', size: 0, isDir: true },
      { path: 'src/booking.py', size: 84, isDir: false },
      { path: 'tests', size: 0, isDir: true },
      { path: 'tests/test_booking.py', size: 112, isDir: false },
    ],
    readmeText: sampleReadme,
    gitAvailable: false,
    gitNote: 'No Git checkout here. Showing files on disk.',
  });

  return {
    sourceType: 'sample',
    sourceLabel: 'samples/good (Room Booking Service)',
    analyzedAt: new Date().toISOString(),
    report,
  };
}
