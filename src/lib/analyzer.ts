import JSZip from 'jszip';
import type { PriorityItem, RepoReport } from '../types/report';

export interface VirtualEntry {
  path: string;
  size: number;
  isDir: boolean;
}

export interface AnalyzeOptions {
  projectName: string;
  entries: VirtualEntry[];
  readmeText?: string | null;
  gitAvailable?: boolean;
  gitNote?: string | null;
  committedEnvPaths?: string[];
  skippedLinks?: string[];
}

const ONE_MIB = 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;
const MAX_ZIP_UNCOMPRESSED = 100 * 1024 * 1024;

const IGNORED_FOLDERS = new Set(['.git', '.hg', '.svn', '__pycache__', 'node_modules', '.venv']);

const README_NAMES = [
  'readme.md',
  'readme',
  'readme.rst',
  'readme.txt',
  'readme.adoc',
  'readme.markdown',
];

const LICENSE_NAMES = [
  'license',
  'license.md',
  'license.txt',
  'license.rst',
  'licence',
  'licence.md',
  'licence.txt',
  'licence.rst',
  'copying',
  'copying.md',
  'copying.txt',
];

const ENV_TEMPLATE_NAMES = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  'env.example',
]);

const SETUP_MANIFEST_NAMES = new Set([
  'package.json',
  'requirements.txt',
  'pyproject.toml',
  'setup.py',
  'setup.cfg',
  'pipfile',
  'poetry.lock',
  'environment.yml',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gemfile',
  'composer.json',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'compose.yml',
  'compose.yaml',
  'makefile',
]);

const SETUP_DOC_NAMES = new Set([
  'install.md',
  'install.txt',
  'install',
  'setup.md',
  'contributing.md',
  'start-here.md',
  'quickstart.md',
]);

const TEST_DIR_NAMES = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
  'specs',
  'e2e',
  'integration_tests',
  'unit_tests',
  'cypress',
  'playwright',
]);

const TEST_CONFIG_NAMES = new Set([
  'pytest.ini',
  'conftest.py',
  'tox.ini',
  'jest.config.js',
  'jest.config.ts',
  'jest.config.mjs',
  'jest.config.cjs',
  'vitest.config.js',
  'vitest.config.ts',
  'vitest.config.mjs',
  'playwright.config.ts',
  'playwright.config.js',
  'cypress.config.ts',
  'cypress.config.js',
  '.mocharc.json',
  '.mocharc.js',
  'phpunit.xml',
  'phpunit.xml.dist',
]);

const SETUP_KEYWORDS = [
  'install',
  'setup',
  'set up',
  'getting started',
  'quick start',
  'quickstart',
  'start here',
  'usage',
  'run',
  'running',
  'development',
  'build',
  'requirements',
  'prerequisites',
];

const SETUP_COMMAND_HINTS = [
  'pip install',
  'npm install',
  'npm run',
  'pnpm ',
  'yarn ',
  'python ',
  'python3 ',
  'pytest',
  'docker ',
  'cargo ',
  'go run',
  'go test',
  'make ',
  'mvn ',
  'gradle ',
];

const SAFE_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

export function parseGithubUrlFlexible(rawInput: string): {
  owner: string;
  repo: string;
  cloneUrl: string;
  webUrl: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 300) {
    throw new Error('Please paste a valid GitHub repository URL.');
  }

  // Support git@github.com:owner/repo.git
  const sshMatch = trimmed.match(/^git@github\.com:([^/]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (sshMatch) {
    const owner = sshMatch[1];
    const repo = sshMatch[2];
    if (!SAFE_SEGMENT_RE.test(owner) || !SAFE_SEGMENT_RE.test(repo) || owner.includes('..') || repo.includes('..')) {
      throw new Error('Repository owner or name contains unsupported characters.');
    }
    return {
      owner,
      repo,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  // Support shorthand owner/repo
  const shortMatch = trimmed.match(/^([A-Za-z0-9][A-Za-z0-9_.-]{0,99})\/([A-Za-z0-9][A-Za-z0-9_.-]{0,99})(?:\.git)?\/?$/);
  if (shortMatch && !trimmed.includes('://') && !trimmed.toLowerCase().startsWith('github.com/')) {
    const owner = shortMatch[1];
    const repo = shortMatch[2];
    if (owner.includes('..') || repo.includes('..')) {
      throw new Error('Repository owner or name contains unsupported characters.');
    }
    return {
      owner,
      repo,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  let candidate = trimmed;
  if (/^(www\.)?github\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (/^http:\/\/(www\.)?github\.com\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('That does not look like a valid GitHub URL. Example: https://github.com/owner/repo');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only public HTTPS GitHub URLs (https://github.com/owner/repo) are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new Error('Only GitHub repository URLs (github.com) are supported.');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error('Please include both the owner and repository name, e.g. https://github.com/owner/repo');
  }

  const owner = segments[0];
  let repo = segments[1];
  if (repo.endsWith('.git')) {
    repo = repo.slice(0, -4);
  }

  if (
    !SAFE_SEGMENT_RE.test(owner) ||
    !SAFE_SEGMENT_RE.test(repo) ||
    owner.includes('..') ||
    repo.includes('..')
  ) {
    throw new Error('Repository owner or name contains unsupported characters.');
  }

  return {
    owner,
    repo,
    cloneUrl: `https://github.com/${owner}/${repo}.git`,
    webUrl: `https://github.com/${owner}/${repo}`,
  };
}

function sortPaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    if (al !== bl) return al < bl ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function baseName(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx === -1 ? p : p.slice(idx + 1);
}

function isEnvTemplate(pathStr: string): boolean {
  return ENV_TEMPLATE_NAMES.has(baseName(pathStr).toLowerCase());
}

function isEnvFile(pathStr: string): boolean {
  const name = baseName(pathStr).toLowerCase();
  if (ENV_TEMPLATE_NAMES.has(name)) return false;
  return name === '.env' || name.startsWith('.env.');
}

function isTestFile(pathStr: string): boolean {
  const parts = pathStr.split('/');
  const name = (parts[parts.length - 1] || '').toLowerCase();
  const dirParts = parts.slice(0, -1).map((p) => p.toLowerCase());

  if (TEST_CONFIG_NAMES.has(name)) return false;
  if (name.startsWith('test_') && name.endsWith('.py')) return true;
  if (name.endsWith('_test.py') || name.endsWith('_test.go') || name.endsWith('_test.rs')) return true;
  if (name.endsWith('_spec.rb')) return true;
  if (/\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) return true;
  if (/(test|tests)\.(java|kt|cs|php)$/.test(name)) return true;

  if (dirParts.some((part) => TEST_DIR_NAMES.has(part))) {
    if (
      !['__init__.py', 'conftest.py', 'readme.md', '.gitkeep'].includes(name) &&
      !name.endsWith('.md') &&
      !name.endsWith('.txt') &&
      !name.endsWith('.json') &&
      !name.endsWith('.yml') &&
      !name.endsWith('.yaml')
    ) {
      return true;
    }
  }

  return false;
}

function fmtBytes(size: number): string {
  if (size >= ONE_MIB) return `${(size / ONE_MIB).toFixed(2)} MiB (${size.toLocaleString()} bytes)`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KiB (${size.toLocaleString()} bytes)`;
  return `${size.toLocaleString()} bytes`;
}

function inspectReadme(text?: string | null) {
  if (!text) {
    return { hasSignals: false, headings: [] as string[], hasCommands: false };
  }
  const headings: string[] = [];
  const headingRe = /^\s{0,3}#{1,4}\s+(.+)$/gm;
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(text)) !== null) {
    const heading = match[1].trim().replace(/#+$/, '').trim();
    const lower = heading.toLowerCase();
    if (SETUP_KEYWORDS.some((kw) => lower.includes(kw)) && !headings.includes(heading)) {
      headings.push(heading);
    }
  }
  const lowerText = text.toLowerCase();
  const hasCommands = text.includes('```') || SETUP_COMMAND_HINTS.some((hint) => lowerText.includes(hint));
  return {
    hasSignals: headings.length > 0 || hasCommands,
    headings: headings.slice(0, 6),
    hasCommands,
  };
}

export function analyzeVirtualFiles(options: AnalyzeOptions): RepoReport {
  const {
    projectName,
    entries,
    readmeText = null,
    gitAvailable = false,
    gitNote = 'Showing files from repository archive or tree.',
    committedEnvPaths = [],
    skippedLinks = [],
  } = options;

  const ignoredSet = new Set<string>();
  const dirSet = new Set<string>();
  const files: Array<{ path: string; size: number }> = [];
  let maxDepthSeen = 0;

  for (const rawEntry of entries) {
    const clean = rawEntry.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    // Check if inside an ignored folder
    let ignoredPrefix: string | null = null;
    for (let i = 0; i < parts.length; i++) {
      const segLower = parts[i].toLowerCase();
      if (IGNORED_FOLDERS.has(segLower)) {
        ignoredPrefix = parts.slice(0, i + 1).join('/');
        break;
      }
    }
    if (ignoredPrefix) {
      ignoredSet.add(ignoredPrefix);
      continue;
    }

    if (parts.length > maxDepthSeen) {
      maxDepthSeen = parts.length;
    }

    // Track parent directories
    for (let i = 1; i < parts.length; i++) {
      dirSet.add(parts.slice(0, i).join('/'));
    }

    if (rawEntry.isDir) {
      dirSet.add(clean);
    } else {
      if (clean === '.git') continue;
      files.push({ path: clean, size: Math.max(0, Number(rawEntry.size) || 0) });
    }
  }

  files.sort((a, b) => {
    const al = a.path.toLowerCase();
    const bl = b.path.toLowerCase();
    if (al !== bl) return al < bl ? -1 : 1;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });

  const ignoredFolders = sortPaths(Array.from(ignoredSet));
  const directories = sortPaths(Array.from(dirSet));
  const foldersRead = 1 + directories.length;

  // Root docs
  const rootMap = new Map<string, string>();
  for (const f of files) {
    if (!f.path.includes('/')) {
      const lower = f.path.toLowerCase();
      if (!rootMap.has(lower)) {
        rootMap.set(lower, f.path);
      }
    }
  }

  const readme = README_NAMES.map((n) => rootMap.get(n)).find(Boolean) ?? null;
  const license = LICENSE_NAMES.map((n) => rootMap.get(n)).find(Boolean) ?? null;
  const gitignore = rootMap.get('.gitignore') ?? null;
  const rootCount = [readme, license, gitignore].filter(Boolean).length;

  // Size checks (regular files only)
  let largestBytes = 0;
  let totalBytes = 0;
  const overLimit: Array<{ path: string; bytes: number }> = [];
  const emptyFiles: string[] = [];

  for (const f of files) {
    totalBytes += f.size;
    if (f.size > largestBytes) largestBytes = f.size;
    if (f.size > ONE_MIB) overLimit.push({ path: f.path, bytes: f.size });
    if (f.size === 0) emptyFiles.push(f.path);
  }
  overLimit.sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));

  // Env checks
  const presentEnv = new Set(files.filter((f) => isEnvFile(f.path)).map((f) => f.path));
  const committedSet = new Set(committedEnvPaths.filter((p) => isEnvFile(p)));
  const committedAndOnDisk = sortPaths([...presentEnv].filter((p) => committedSet.has(p)));
  const committedOnly = sortPaths([...committedSet].filter((p) => !presentEnv.has(p)));
  const onDiskOnly = sortPaths([...presentEnv].filter((p) => !committedSet.has(p)));
  const templates = sortPaths(files.filter((f) => isEnvTemplate(f.path)).map((f) => f.path));

  // Tests
  const testDirs = sortPaths(
    directories.filter((d) => TEST_DIR_NAMES.has(baseName(d).toLowerCase())),
  );
  const testConfigs = sortPaths(
    files.filter((f) => TEST_CONFIG_NAMES.has(baseName(f.path).toLowerCase())).map((f) => f.path),
  );
  const testFiles = sortPaths(files.filter((f) => isTestFile(f.path)).map((f) => f.path));
  const testsDetected = testDirs.length > 0 || testConfigs.length > 0 || testFiles.length > 0;

  // Setup checks
  const readmeInfo = inspectReadme(readmeText);
  const nestedReadmes = sortPaths(
    files
      .filter((f) => f.path.includes('/') && README_NAMES.includes(baseName(f.path).toLowerCase()))
      .map((f) => f.path),
  );
  const manifests = sortPaths(
    files
      .filter((f) => SETUP_MANIFEST_NAMES.has(baseName(f.path).toLowerCase()))
      .map((f) => f.path),
  );
  const setupDocs = sortPaths(
    files
      .filter((f) => SETUP_DOC_NAMES.has(baseName(f.path).toLowerCase()))
      .map((f) => f.path),
  );

  // Priorities
  const priorities: PriorityItem[] = [];
  if (files.length === 0 && foldersRead <= 1) {
    priorities.push({
      priority: 'high',
      category: 'Incomplete folder',
      title: 'Project folder appears empty',
      whyItMatters:
        'No regular files were found in this directory, so there is no source code or setup guide to review yet.',
      nextStep:
        'Confirm the archive extracted properly or ask the author to share the complete project directory.',
      evidence: [`Folders opened: ${foldersRead}`, 'Regular files found: 0'],
    });
  } else {
    const committedEnvs = [...committedAndOnDisk, ...committedOnly];
    if (committedEnvs.length > 0) {
      priorities.push({
        priority: 'high',
        category: 'Environment secrets',
        title: `${committedEnvs.length} environment file(s) committed in Git HEAD`,
        whyItMatters:
          'Committed .env files often expose API keys, database passwords, or internal tokens in repository history.',
        nextStep:
          'Check these paths immediately before sharing the repo. Rotate any real credentials and untrack the file.',
        evidence: committedEnvs.slice(0, 10),
      });
    }

    if (onDiskOnly.length > 0) {
      priorities.push({
        priority: gitignore ? 'medium' : 'high',
        category: 'Environment files',
        title: `${onDiskOnly.length} local environment file(s) found on disk`,
        whyItMatters: gitignore
          ? 'Local environment files exist inside the folder. Verify they are excluded by .gitignore and intended only for local use.'
          : 'Environment files are present and no root .gitignore was found, creating high risk of accidental secret commits.',
        nextStep:
          'Verify .gitignore covers .env files and confirm no real secrets were bundled into the repository or archive.',
        evidence: onDiskOnly.slice(0, 10),
      });
    }

    if (!readme) {
      priorities.push({
        priority: 'high',
        category: 'Documentation',
        title: 'Root README is missing',
        whyItMatters:
          'Without a top-level README, reviewers have no clear entry point for project purpose or setup steps.',
        nextStep:
          'Look for setup docs or dependency manifests below, or ask the author for run instructions.',
        evidence:
          nestedReadmes.length > 0
            ? nestedReadmes.slice(0, 5).map((p) => `Nested README: ${p}`)
            : manifests.length > 0
              ? manifests.slice(0, 5).map((p) => `Setup manifest: ${p}`)
              : ['No README file found at repository root'],
      });
    } else if (readmeText !== null && !readmeInfo.hasSignals) {
      priorities.push({
        priority: 'medium',
        category: 'Documentation',
        title: `${readme} may be missing setup instructions`,
        whyItMatters:
          'A root README exists, but no common setup headings or runnable install commands were detected.',
        nextStep: `Open ${readme} first to check whether environment setup and run commands are documented.`,
        evidence: [`Root README: ${readme}`],
      });
    }

    if (overLimit.length > 0) {
      priorities.push({
        priority: 'medium',
        category: 'File sizes',
        title: `${overLimit.length} file(s) exceed the 1 MiB threshold`,
        whyItMatters:
          'Oversized files often indicate committed binaries, datasets, media assets, or compiled bundles that bloat clones.',
        nextStep:
          'Check whether these files belong in source control or should move to Git LFS, release assets, or .gitignore.',
        evidence: overLimit.slice(0, 8).map((item) => `${item.path} — ${fmtBytes(item.bytes)}`),
      });
    }

    if (!testsDetected) {
      priorities.push({
        priority: 'medium',
        category: 'Testing',
        title: 'No automated tests detected',
        whyItMatters:
          'No test folders, test-named files, or common test runner configs were found during filename scanning.',
        nextStep:
          'Ask the team how changes are verified and inspect core logic carefully during code review.',
        evidence: [
          'Checked for tests/, __tests__/, spec/, test_*.py, *.test.*, *.spec.*, and test configs',
        ],
      });
    }

    if (!gitignore) {
      priorities.push({
        priority: 'medium',
        category: 'Repository hygiene',
        title: 'Root .gitignore is missing',
        whyItMatters:
          'Missing ignore rules make it easy for caches, virtual environments, and local secrets to leak into commits.',
        nextStep: 'Check whether build artifacts or local config files were accidentally included.',
        evidence: ['No .gitignore at repository root'],
      });
    }

    if (!license) {
      priorities.push({
        priority: 'low',
        category: 'Licensing',
        title: 'Root license file is missing',
        whyItMatters:
          'Without a LICENSE or LICENCE file, reuse rights and open-source distribution terms remain ambiguous.',
        nextStep: 'Confirm intended licensing terms with the repository owner before reusing or publishing.',
        evidence: ['Checked root for LICENSE, LICENCE, COPYING (case-insensitive)'],
      });
    }

    if (skippedLinks.length > 0) {
      priorities.push({
        priority: 'low',
        category: 'Scan coverage',
        title: `${skippedLinks.length} symlink(s) or mapped folder(s) were skipped`,
        whyItMatters:
          'Links are skipped for safety so the scanner cannot loop or follow paths outside the project folder.',
        nextStep: 'Inspect linked targets manually if they point to datasets, exports, or shared modules.',
        evidence: skippedLinks.slice(0, 8),
      });
    }

    if (emptyFiles.length > 0) {
      priorities.push({
        priority: 'low',
        category: 'File hygiene',
        title: `${emptyFiles.length} empty (0-byte) file(s) found`,
        whyItMatters:
          'Zero-byte files may be intentional markers (like __init__.py or .gitkeep) or accidental unfinished placeholders.',
        nextStep: 'Skim the list below to confirm none are broken exports or unfinished source files.',
        evidence: emptyFiles.slice(0, 8),
      });
    }

    if (priorities.length === 0) {
      priorities.push({
        priority: 'low',
        category: 'Ready to review',
        title: 'Core repository checks passed — start with README and tests',
        whyItMatters:
          'Root documentation, license, ignore rules, and test files are present, with no oversized files or exposed .env files detected.',
        nextStep: `Read ${readme ?? 'the project root'} for setup steps, then run the detected test suite before diving into application source code.`,
        evidence: [
          readme ? `README: ${readme}` : 'README present',
          `Tests detected: ${testFiles.length} file(s)`,
        ],
      });
    }
  }

  // Overall status
  let status: RepoReport['status'] = 'healthy';
  let headline = `Clean first pass — ${rootCount}/3 root essentials present and no high-risk structure flags found.`;
  if (files.length === 0) {
    status = 'incomplete';
    headline = 'Folder appears empty — no regular files to inspect yet.';
  } else {
    const highCount = priorities.filter((p) => p.priority === 'high').length;
    const mediumCount = priorities.filter((p) => p.priority === 'medium').length;
    if (highCount > 0) {
      status = 'attention';
      headline = `${highCount} high-priority finding${highCount !== 1 ? 's' : ''} should be checked before opening the source code.`;
    } else if (mediumCount > 0) {
      status = 'attention';
      headline = `Core root files look mostly in place, with ${mediumCount} medium-priority item${mediumCount !== 1 ? 's' : ''} worth checking first.`;
    }
  }

  const established = [
    `Inventoried ${files.length.toLocaleString()} regular file(s) across ${foldersRead.toLocaleString()} opened folder(s) (${fmtBytes(totalBytes)} total).`,
    `Verified root essentials (${rootCount}/3): README ${readme ? `found (${readme})` : 'missing'}, License ${license ? `found (${license})` : 'missing'}, .gitignore ${gitignore ? 'found' : 'missing'}.`,
    gitAvailable
      ? `Checked Git HEAD and disk for environment filenames (without reading file contents): ${committedAndOnDisk.length + committedOnly.length} committed, ${onDiskOnly.length} on disk only.`
      : `Checked repository filenames for environment files (without reading contents): ${onDiskOnly.length} found.`,
    testsDetected
      ? `Detected test artifacts: ${testFiles.length} test file(s), ${testDirs.length} test folder(s), ${testConfigs.length} test config(s).`
      : 'Scanned filenames and directories for standard test conventions and found no automated test files.',
    `Flagged ${overLimit.length} file(s) over 1 MiB and ${emptyFiles.length} empty (0-byte) file(s).`,
  ];

  const humanReview = [
    'Code quality, architecture, security logic, and correctness — this pass inspects structure and metadata, not source code behavior.',
    readme
      ? `Verify that setup steps in ${readme} actually succeed on a clean environment.`
      : 'Confirm how to install dependencies and run the project, since no top-level README was found.',
    testsDetected
      ? 'Run the detected tests and inspect assertions — file presence does not prove tests pass or cover critical paths.'
      : 'Confirm with the team whether tests live elsewhere or how correctness is verified.',
    presentEnv.size > 0 || committedSet.size > 0
      ? 'Inspect flagged .env paths manually (this tool never reads .env contents) to confirm whether real secrets are exposed.'
      : 'Check source files and commit history for hardcoded secrets outside standard .env filenames.',
  ];

  if (ignoredFolders.length > 0 || skippedLinks.length > 0) {
    humanReview.push(
      `Check excluded locations if relevant: ${ignoredFolders.length} ignored folder(s) and ${skippedLinks.length} skipped symlink(s) were intentionally not traversed.`,
    );
  }
  if (license) {
    humanReview.push(
      `Confirm the license terms inside ${license} match your organization's compliance requirements.`,
    );
  }

  const summaryLine = `Summary: ${rootCount}/3 root files, ${
    testsDetected ? `${testFiles.length.toLocaleString()} test file(s)` : 'no tests detected'
  }, ${overLimit.length.toLocaleString()} oversized, ${emptyFiles.length.toLocaleString()} empty, ${
    gitAvailable ? `${committedSet.size.toLocaleString()} committed .env` : 'HEAD unavailable'
  }, 0 read problems`;

  const markdownLines = [
    `## repogaurd Repo Health Review — \`${projectName}\``,
    '',
    `**Overview:** ${headline}`,
    `**Quick stats:** ${rootCount}/3 root essentials · ${files.length.toLocaleString()} files (${fmtBytes(totalBytes)}) · ${
      testsDetected ? `Tests detected (${testFiles.length} files)` : 'No tests detected'
    } · ${overLimit.length} oversized (>1 MiB)`,
    '',
    '### Inspect First',
    ...priorities.flatMap((p, idx) => {
      const lines = [`${idx + 1}. **[${p.priority.toUpperCase()}] ${p.title}** — ${p.nextStep}`];
      if (p.evidence.length > 0) {
        lines.push(`   - *Evidence:* ${p.evidence.slice(0, 4).map((e) => `\`${e}\``).join(', ')}`);
      }
      return lines;
    }),
    '',
    '### Still Requires Human Review',
    ...humanReview.map((note) => `- [ ] ${note}`),
  ];

  const cliLines = [
    `Repo health for ${projectName}`,
    summaryLine,
    '',
    'Inspect first',
    ...priorities.map(
      (p, idx) =>
        `  ${idx + 1}. [${p.priority.toUpperCase()}] ${p.title}\n     Next: ${p.nextStep}`,
    ),
    '',
    'Root files',
    `  README                   ${readme ? `found (${readme})` : 'missing'}`,
    `  License                  ${license ? `found (${license})` : 'missing'}`,
    `  .gitignore               ${gitignore ? `found (${gitignore})` : 'missing'}`,
    '',
    'Automated tests',
    `  Status                   ${testsDetected ? `detected (${testFiles.length} files)` : 'none detected'}`,
    '',
    'File sizes',
    `  Regular files checked    ${files.length.toLocaleString()}`,
    `  Largest file             ${largestBytes.toLocaleString()} bytes`,
    `  Regular file bytes       ${totalBytes.toLocaleString()}`,
    `  Over 1 MiB               ${overLimit.length === 0 ? 'none' : overLimit.length.toLocaleString()}`,
    `  Empty files              ${emptyFiles.length === 0 ? 'none' : emptyFiles.length.toLocaleString()}`,
  ];

  return {
    projectName,
    status,
    headline,
    summaryLine,
    priorities,
    rootChecks: {
      count: rootCount,
      total: 3,
      readme,
      license,
      gitignore,
    },
    setupChecks: {
      readmeHasSetupSignals: readmeInfo.hasSignals,
      readmeSetupHeadings: readmeInfo.headings,
      readmeHasCommands: readmeInfo.hasCommands,
      nestedReadmes,
      manifests,
      setupDocs,
    },
    testChecks: {
      detected: testsDetected,
      testDirs,
      testFiles,
      testConfigs,
    },
    sizeChecks: {
      candidates: files.length,
      regularCount: files.length,
      largestBytes,
      totalBytes,
      overLimit,
      emptyFiles,
    },
    envChecks: {
      gitAvailable,
      gitNote,
      committedAndOnDisk,
      committedOnly,
      onDiskOnly,
      templates,
    },
    coverage: {
      foldersRead,
      maxDepthSeen,
      ignoredFolders,
      skippedLinks: sortPaths(skippedLinks),
      skippedSpecial: [],
      problems: [],
    },
    established,
    humanReview,
    exports: {
      cliText: cliLines.join('\n'),
      markdown: markdownLines.join('\n'),
    },
  };
}

export async function analyzeZipBuffer(
  buffer: ArrayBuffer | Uint8Array,
  projectName: string,
): Promise<RepoReport> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('That file could not be opened as a valid ZIP archive.');
  }

  const allObjects = Object.values(zip.files);
  if (allObjects.length > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP archive has too many entries (limit is ${MAX_ZIP_ENTRIES.toLocaleString()}).`);
  }

  const sanitized: Array<{
    cleanPath: string;
    isDir: boolean;
    obj: JSZip.JSZipObject;
    isSymlink: boolean;
  }> = [];

  for (const obj of allObjects) {
    const normalized = obj.name.replace(/\\/g, '/');
    if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
      throw new Error('ZIP archive contains an unsafe file path.');
    }
    const clean = normalized.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    if (clean === '__MACOSX' || clean.startsWith('__MACOSX/')) continue;

    // Detect Unix symlink external attribute if present
    const extAttr = (obj as unknown as { unixPermissions?: number }).unixPermissions;
    const isSymlink = typeof extAttr === 'number' && ((extAttr & 0o170000) === 0o120000);

    sanitized.push({
      cleanPath: clean,
      isDir: obj.dir,
      obj,
      isSymlink,
    });
  }

  // Unwrap single top-level wrapper folder (standard GitHub ZIP downloads)
  const topLevelSegments = new Set(sanitized.map((item) => item.cleanPath.split('/')[0]));
  let unwrapPrefix = '';
  if (topLevelSegments.size === 1) {
    const soleRoot = Array.from(topLevelSegments)[0];
    const hasNested = sanitized.some((item) => item.cleanPath.startsWith(`${soleRoot}/`));
    if (hasNested) {
      unwrapPrefix = `${soleRoot}/`;
    }
  }

  const entries: VirtualEntry[] = [];
  const skippedLinks: string[] = [];
  let totalUncompressed = 0;
  let rootReadmeObj: JSZip.JSZipObject | null = null;
  let rootReadmePriority = Number.POSITIVE_INFINITY;

  for (const item of sanitized) {
    let relPath = item.cleanPath;
    if (unwrapPrefix) {
      if (relPath === unwrapPrefix.slice(0, -1)) continue;
      if (relPath.startsWith(unwrapPrefix)) {
        relPath = relPath.slice(unwrapPrefix.length);
      }
    }
    if (!relPath) continue;

    if (item.isSymlink) {
      skippedLinks.push(relPath);
      continue;
    }

    if (item.isDir) {
      entries.push({ path: relPath, size: 0, isDir: true });
      continue;
    }

    // Obtain uncompressed byte size safely (never opening .env contents)
    const internalData = (item.obj as unknown as { _data?: { uncompressedSize?: number } })._data;
    let size = typeof internalData?.uncompressedSize === 'number' ? internalData.uncompressedSize : -1;
    if (size < 0) {
      const bytes = await item.obj.async('uint8array');
      size = bytes.byteLength;
    }

    totalUncompressed += size;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED) {
      throw new Error('ZIP archive exceeds the 100 MiB uncompressed safety limit.');
    }

    entries.push({ path: relPath, size, isDir: false });

    // Track root README for safe setup-signal inspection (never read .env!)
    if (!relPath.includes('/')) {
      const idx = README_NAMES.indexOf(relPath.toLowerCase());
      if (idx !== -1 && idx < rootReadmePriority) {
        rootReadmePriority = idx;
        rootReadmeObj = item.obj;
      }
    }
  }

  let readmeText: string | null = null;
  if (rootReadmeObj) {
    try {
      const rawText = await rootReadmeObj.async('string');
      readmeText = rawText.slice(0, 32 * 1024);
    } catch {
      readmeText = null;
    }
  }

  return analyzeVirtualFiles({
    projectName,
    entries,
    readmeText,
    gitAvailable: false,
    gitNote: 'ZIP archive scan (Git commit history not present). Showing files inside archive.',
    skippedLinks,
  });
}
