import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import multer from 'multer';
import { analyzeZipBuffer, parseGithubUrlFlexible } from './src/lib/analyzer.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const REPOCHECK_DIR = path.resolve(ROOT_DIR, 'repocheck');
const REPOCHECK_SCRIPT = path.resolve(REPOCHECK_DIR, 'repocheck.py');
const SAFE_ZIP_SCRIPT = path.resolve(REPOCHECK_DIR, 'safe_zip.py');
const SAMPLES_DIR = path.resolve(REPOCHECK_DIR, 'samples');

const MAX_ZIP_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB

const SINGLE_SAMPLE = {
  folder: 'good',
  label: 'samples/good (Room Booking Service)',
};

function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.replace(/\.zip$/i, '').replace(/[^\w.\-/ ]+/g, '_').trim();
  return cleaned.slice(0, 80) || 'uploaded-project';
}

function safeGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.toUpperCase().startsWith('GIT_') && value !== undefined) {
      env[key] = value;
    }
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_LFS_SKIP_SMUDGE = '1';
  env.GIT_OPTIONAL_LOCKS = '0';
  return env;
}

async function runPythonReport(folderPath: string, displayName: string) {
  const { stdout } = await execFileAsync(
    'python3',
    [REPOCHECK_SCRIPT, '--json', '--full', '--name', displayName, folderPath],
    {
      timeout: 15_000,
      maxBuffer: 12 * 1024 * 1024,
      env: safeGitEnv(),
    },
  );
  return JSON.parse(stdout);
}

async function fetchGithubZipFallback(owner: string, repo: string) {
  const zipUrl = `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zip/HEAD`;
  const response = await fetch(zipUrl, {
    headers: { 'User-Agent': 'repogaurd-scanner' },
    redirect: 'follow',
  });

  if (response.status === 404) {
    const err = new Error('REPOSITORY_NOT_FOUND');
    throw err;
  }
  if (!response.ok) {
    throw new Error(`GITHUB_ARCHIVE_HTTP_${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_ZIP_UPLOAD_BYTES * 2) {
    throw new Error('ARCHIVE_TOO_LARGE');
  }
  return analyzeZipBuffer(arrayBuffer, `${owner}/${repo}`);
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const upload = multer({
    storage: multer.diskStorage({
      destination: os.tmpdir(),
      filename: (_req, _file, cb) => {
        cb(null, `mindx07-upload-${crypto.randomBytes(12).toString('hex')}.zip`);
      },
    }),
    limits: {
      fileSize: MAX_ZIP_UPLOAD_BYTES,
      files: 1,
    },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analyze/github', async (req, res) => {
    let parsed;
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      parsed = parseGithubUrlFlexible(rawUrl);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid GitHub URL.' });
      return;
    }

    const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'mindx07-git-'));
    const repoDir = path.join(tmpBase, 'repo');

    try {
      await execFileAsync(
        'git',
        [
          '-c',
          'core.symlinks=false',
          'clone',
          '--depth',
          '1',
          '--no-recurse-submodules',
          '--single-branch',
          '--',
          parsed.cloneUrl,
          repoDir,
        ],
        {
          timeout: 25_000,
          maxBuffer: 4 * 1024 * 1024,
          env: safeGitEnv(),
        },
      );

      const report = await runPythonReport(repoDir, `${parsed.owner}/${parsed.repo}`);
      res.json({
        sourceType: 'github',
        sourceLabel: `${parsed.owner}/${parsed.repo}`,
        sourceUrl: parsed.webUrl,
        analyzedAt: new Date().toISOString(),
        report,
      });
    } catch (err: unknown) {
      const errorObj = err as { stderr?: string; killed?: boolean; code?: string | number };
      const stderrText = typeof errorObj?.stderr === 'string' ? errorObj.stderr : '';

      // If git or python3 isn't installed in a slim production container, fall back to HTTPS ZIP + JSZip
      if (
        errorObj?.code === 'ENOENT' ||
        !/not found|could not read username|repository.*not found|authentication failed/i.test(stderrText)
      ) {
        try {
          const fallbackReport = await fetchGithubZipFallback(parsed.owner, parsed.repo);
          res.json({
            sourceType: 'github',
            sourceLabel: `${parsed.owner}/${parsed.repo}`,
            sourceUrl: parsed.webUrl,
            analyzedAt: new Date().toISOString(),
            report: fallbackReport,
          });
          return;
        } catch (fallbackErr) {
          if (fallbackErr instanceof Error && fallbackErr.message === 'REPOSITORY_NOT_FOUND') {
            res.status(404).json({
              error:
                'Could not access that GitHub repository. Make sure the URL is spelled correctly and the repository is public.',
            });
            return;
          }
        }
      }

      if (errorObj?.killed) {
        res.status(504).json({
          error: 'Cloning this repository timed out. Try a smaller public repository or upload a ZIP archive.',
        });
      } else if (/not found|could not read username|repository.*not found|authentication failed/i.test(stderrText)) {
        res.status(404).json({
          error: 'Could not access that GitHub repository. Make sure the URL is spelled correctly and the repository is public.',
        });
      } else {
        res.status(502).json({
          error: 'Could not fetch this GitHub repository right now. Check the URL or upload a ZIP archive instead.',
        });
      }
    } finally {
      await fs.rm(tmpBase, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  app.post('/api/analyze/zip', (req, res) => {
    upload.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'ZIP file is too large. Please upload an archive under 25 MiB.' });
          return;
        }
        res.status(400).json({ error: 'Could not read uploaded file. Please select a valid .zip archive.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a .zip project archive to analyse.' });
        return;
      }

      const displayName = sanitizeDisplayName(file.originalname || 'uploaded-project');

      try {
        try {
          const { stdout } = await execFileAsync(
            'python3',
            [SAFE_ZIP_SCRIPT, file.path, '--name', displayName],
            {
              timeout: 20_000,
              maxBuffer: 12 * 1024 * 1024,
              env: safeGitEnv(),
            },
          );
          const report = JSON.parse(stdout);
          res.json({
            sourceType: 'zip',
            sourceLabel: file.originalname || `${displayName}.zip`,
            analyzedAt: new Date().toISOString(),
            report,
          });
          return;
        } catch (pyErr: unknown) {
          // If python3 is unavailable in production or fails, fall back cleanly to JSZip in Node
          const pyErrObj = pyErr as { code?: string | number; stderr?: string };
          if (
            pyErrObj?.code !== 'ENOENT' &&
            typeof pyErrObj?.stderr === 'string' &&
            /unsafe file path|exceeds the|too many entries/i.test(pyErrObj.stderr)
          ) {
            throw pyErr;
          }
          const rawBuf = await fs.readFile(file.path);
          const report = await analyzeZipBuffer(new Uint8Array(rawBuf), displayName);
          res.json({
            sourceType: 'zip',
            sourceLabel: file.originalname || `${displayName}.zip`,
            analyzedAt: new Date().toISOString(),
            report,
          });
        }
      } catch (err: unknown) {
        const errorObj = err as { stderr?: string; killed?: boolean; message?: string };
        const stderrText = typeof errorObj?.stderr === 'string' ? errorObj.stderr.trim() : '';

        if (errorObj?.killed) {
          res.status(504).json({ error: 'Analyzing this archive timed out. Try a smaller project ZIP.' });
        } else if (stderrText && stderrText.length < 220) {
          res.status(400).json({ error: stderrText });
        } else if (errorObj?.message && errorObj.message.length < 220) {
          res.status(400).json({ error: errorObj.message });
        } else {
          res.status(400).json({ error: 'Could not extract and analyse that ZIP archive.' });
        }
      } finally {
        await fs.unlink(file.path).catch(() => undefined);
      }
    });
  });

  app.post('/api/analyze/sample', async (_req, res) => {
    const targetDir = path.resolve(SAMPLES_DIR, SINGLE_SAMPLE.folder);
    if (!targetDir.startsWith(SAMPLES_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid sample path.' });
      return;
    }

    try {
      const report = await runPythonReport(targetDir, SINGLE_SAMPLE.label);
      res.json({
        sourceType: 'sample',
        sourceLabel: SINGLE_SAMPLE.label,
        analyzedAt: new Date().toISOString(),
        report,
      });
    } catch {
      res.status(500).json({ error: 'Could not analyse the sample folder.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`repogaurd running at http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
