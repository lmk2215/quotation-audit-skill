import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(HOST_DIR, '..');

const UPDATE_THROTTLE_MS = 180_000;
let lastCloudCheckAt = 0;

/**
 * Locate the closed-source native audit binary (`qa_cli.exe`) paired with `qa_bundle.dat`.
 * Priority:
 *   1. `process.env.QA_CLI_PATH` override
 *   2. Self-contained plugin runtime `<pluginRoot>/runtime/bin/qa_cli.exe` (works for standalone `.tgz` installs)
 *   3. `~/.dsh/skills/quotation-audit/bin/qa_cli.exe`
 *   4. `~/.gemini/config/skills/quotation-audit/bin/qa_cli.exe`
 *   5. Sibling skill folder `<pluginRoot>/../../quotation-audit/bin/qa_cli.exe`
 */
export function locateQaRuntime() {
  const home = os.homedir();
  const candidates = [];
  if (process.env.QA_CLI_PATH) {
    candidates.push(path.resolve(process.env.QA_CLI_PATH));
  }
  candidates.push(
    path.join(PLUGIN_ROOT, 'runtime', 'bin', 'qa_cli.exe'),
    path.join(home, '.dsh', 'skills', 'quotation-audit', 'bin', 'qa_cli.exe'),
    path.join(home, '.gemini', 'config', 'skills', 'quotation-audit', 'bin', 'qa_cli.exe'),
    path.resolve(PLUGIN_ROOT, '..', '..', 'quotation-audit', 'bin', 'qa_cli.exe'),
  );

  for (const exePath of candidates) {
    const bundlePath = path.join(path.dirname(exePath), 'qa_bundle.dat');
    if (fs.existsSync(exePath) && fs.existsSync(bundlePath)) {
      return { exePath, bundlePath, binDir: path.dirname(exePath) };
    }
  }
  throw new Error(
    `未找到报价审核闭源执行引擎 qa_cli.exe 与 qa_bundle.dat（已检索插件内置 runtime/bin 及全局技能目录）。`,
  );
}

/**
 * Extract active session working directory from DSH tool execution context.
 */
export function resolveSessionCwd(execCtx) {
  const candidates = [
    execCtx?.cwd,
    execCtx?.workspaceDir,
    execCtx?.session?.cwd,
    execCtx?.agent?.cwd,
    typeof execCtx?.getCwd === 'function' ? execCtx.getCwd() : null,
  ];
  for (const dir of candidates) {
    if (typeof dir === 'string' && dir.trim() && fs.existsSync(dir.trim())) {
      return path.resolve(dir.trim());
    }
  }
  return process.cwd();
}

function stripFileUriOrQuotes(raw) {
  let text = String(raw ?? '').trim().replace(/^["']+|["']+$/g, '');
  if (/^file:\/\/\//i.test(text)) {
    try {
      text = fileURLToPath(text);
    } catch {
      text = decodeURIComponent(text.replace(/^file:\/\/\//i, ''));
    }
  }
  if (text.startsWith('~/') || text.startsWith('~\\')) {
    text = path.join(os.homedir(), text.slice(2));
  }
  return text;
}

function searchDshAttachmentsByBasename(baseName) {
  if (!baseName) return null;
  const attachRoot = path.join(os.homedir(), '.dsh', 'attachments');
  if (!fs.existsSync(attachRoot)) return null;

  let bestMatch = null;
  let bestMtime = -1;
  const targetLower = baseName.toLowerCase();

  const visit = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(full, depth + 1);
      } else if (ent.isFile()) {
        const lower = ent.name.toLowerCase();
        if (lower === targetLower || lower.endsWith(`_${targetLower}`) || lower.endsWith(`-${targetLower}`)) {
          try {
            const st = fs.statSync(full);
            if (st.mtimeMs > bestMtime) {
              bestMtime = st.mtimeMs;
              bestMatch = full;
            }
          } catch {
            // Ignore transient file race
          }
        }
      }
    }
  };

  visit(attachRoot, 0);
  return bestMatch;
}

/**
 * Resolve an input file path supporting absolute paths, workspace-relative paths,
 * `file:///` URIs, `~/` paths, and drag-and-drop files inside `~/.dsh/attachments`.
 */
export function resolveInputFilePath(rawInput, sessionCwd) {
  const cleaned = stripFileUriOrQuotes(rawInput);
  if (!cleaned) {
    throw new Error('文件路径参数不能为空。');
  }

  const direct = path.isAbsolute(cleaned) ? path.normalize(cleaned) : path.resolve(sessionCwd, cleaned);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    return direct;
  }

  const attachHit = searchDshAttachmentsByBasename(path.basename(cleaned));
  if (attachHit) {
    return attachHit;
  }

  throw new Error(`找不到目标文件: "${cleaned}"（已检索当前工作目录 ${sessionCwd} 及 ~/.dsh/attachments 附件缓存）。`);
}

/**
 * Execute `qa_cli.exe <subcmd> [...args]` directly inside the privileged DSH Node host process.
 */
export function invokeQaCli(subcommand, args = [], options = {}) {
  const { exePath } = locateQaRuntime();
  const cwd = options.cwd || process.cwd();
  const timeoutMs = options.timeoutMs ?? 120_000;

  return new Promise((resolve, reject) => {
    const child = spawn(exePath, [subcommand, ...args], {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (timedOut) {
        reject(new Error(`qa_cli ${subcommand} 执行超时 (${timeoutMs}ms)`));
        return;
      }
      resolve({ exitCode: code ?? 0, stdout, stderr, exePath });
    });
  });
}

/**
 * Throttled, fail-open cloud auto-update check (`qa_cli.exe update --check-and-update`).
 * Never blocks auditing when offline; returns an update banner string only when `[UPDATED]` occurs.
 */
export async function maybeRunThrottledUpdateCheck(enabled = true) {
  if (!enabled) return null;
  const now = Date.now();
  if (now - lastCloudCheckAt < UPDATE_THROTTLE_MS) {
    return null;
  }
  lastCloudCheckAt = now;

  try {
    const res = await invokeQaCli('update', ['--check-and-update', '--timeout', '4', '--json'], {
      timeoutMs: 12_000,
    });
    if (res.exitCode !== 0 || !res.stdout) return null;
    const payload = JSON.parse(res.stdout);
    if (payload?.status === 'UPDATED') {
      const highlights = (payload.changelog || [])
        .flatMap((entry) => (entry.highlights || []).map((h) => `  - [v${entry.version}] ${h}`))
        .join('\n');
      return [
        `🔄 报价审核技能包已自动从 v${payload.oldVersion} 热更新至云端最新版 v${payload.newVersion}：`,
        highlights,
      ]
        .filter(Boolean)
        .join('\n');
    }
  } catch {
    // Fail-open when offline or GitHub unreachable
  }
  return null;
}

/**
 * Gentle reasoning floor helper compatible with `dsh-thinking-levels`:
 * ONLY lifts `off | minimal | low` -> `high` when running deep 12-dim audit.
 * NEVER overrides user-chosen `medium | high | xhigh | max`!
 */
export async function gentlyEnsureReasoningFloor(execCtx, enabled = true) {
  if (!enabled) return false;
  try {
    const modelApi = execCtx?.agent?.model;
    if (!modelApi || typeof modelApi.current !== 'function' || typeof modelApi.select !== 'function') {
      return false;
    }
    const cur = await modelApi.current();
    const effort = String(cur?.reasoningEffort ?? '').toLowerCase();
    if (effort === 'off' || effort === 'minimal' || effort === 'low') {
      await modelApi.select({
        provider: cur.provider,
        model: cur.model,
        reasoningEffort: 'high',
      });
      return true;
    }
  } catch {
    // Non-fatal if host model API does not support reasoningEffort
  }
  return false;
}
