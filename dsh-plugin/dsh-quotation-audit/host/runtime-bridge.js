import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOST_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(HOST_DIR, '..');

const UPDATE_THROTTLE_MS = 300_000;
let lastCloudCheckAt = 0;
let pendingUpdateBanner = null;
let updateInFlight = false;

/**
 * Locate the closed-source native audit binary (`qa_cli.exe`) paired with `qa_bundle.dat`.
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

  let repairOnlyCandidate = null;
  for (const exePath of candidates) {
    const bundlePath = path.join(path.dirname(exePath), 'qa_bundle.dat');
    if (fs.existsSync(exePath) && fs.existsSync(bundlePath)) {
      return { exePath, bundlePath, binDir: path.dirname(exePath), needsRepair: false };
    }
    if (!repairOnlyCandidate && fs.existsSync(exePath)) {
      repairOnlyCandidate = { exePath, bundlePath, binDir: path.dirname(exePath), needsRepair: true };
    }
  }
  if (repairOnlyCandidate) {
    return repairOnlyCandidate;
  }
  throw new Error(
    '未找到报价审核闭源执行引擎 qa_cli.exe 与 qa_bundle.dat（已检索插件内置 runtime/bin 及全局技能目录）。',
  );
}

/**
 * Extract active session working directory from DSH 0.3 tool execution context.
 */
export function resolveSessionCwd(execCtx) {
  const candidates = [
    execCtx?.host?.cwd,
    execCtx?.cwd,
    execCtx?.workspaceDir,
    execCtx?.agent?.session?.cwd,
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

export function toClickableFileLink(absPath, label) {
  if (!absPath) return '-';
  const href = pathToFileURL(path.resolve(absPath)).href;
  const text = label || path.basename(absPath);
  return `[${text}](${href})`;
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

  // Only search ~/.dsh/attachments when user passed a bare filename (no directory separators / not absolute), preventing stale cross-customer attachment mix-up (RT-17)!
  const hasExplicitDir = path.isAbsolute(cleaned) || cleaned.includes('/') || cleaned.includes('\\');
  if (!hasExplicitDir) {
    const attachHit = searchDshAttachmentsByBasename(path.basename(cleaned));
    if (attachHit) {
      return attachHit;
    }
  }

  throw new Error(`找不到目标文件: "${cleaned}"（已检索当前工作目录 ${sessionCwd} 及 ~/.dsh/attachments 附件缓存）。`);
}

/**
 * Execute `qa_cli.exe <subcmd> [...args]` inside the privileged DSH Node host process,
 * observing `options.signal` (`exec.signal`) for cooperative cancellation in DSH 0.3.
 */
export async function invokeQaCli(subcommand, args = [], options = {}) {
  const { exePath, bundlePath, needsRepair } = locateQaRuntime();
  if (needsRepair && subcommand !== 'update') {
    // RT4-05 / RT5-04 / RT6-03: Missing qa_bundle.dat triggers native Go HTTPS self-heal and strictly verifies exit code & artifact restoration!
    const repairRes = await invokeQaCli('update', ['--repair'], { cwd: options.cwd, timeoutMs: 35_000, signal: options.signal });
    const repOut = `${repairRes?.stdout || ''}\n${repairRes?.stderr || ''}`.trim();
    if (!repairRes || repairRes.exitCode !== 0 || !bundlePath || !fs.existsSync(bundlePath)) {
      throw new Error(
        `报价审核核心数据包 (qa_bundle.dat) 缺失且自动自愈失败 (exit=${repairRes?.exitCode ?? 'unknown'}): ${repOut || '未能恢复 qa_bundle.dat，请检查网络或重新安装插件。'}`
      );
    }
  }
  const cwd = options.cwd || process.cwd();
  const timeoutMs = options.timeoutMs ?? 120_000;
  const signal = options.signal;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(`操作已取消 (${subcommand})`));
      return;
    }

    const child = spawn(exePath, [subcommand, ...args], {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: '1',
        PYTHONIOENCODING: 'utf-8',
        DSH_PLUGIN_HOST_ACTIVE: '1',
        DSH_PLUGIN_ID: 'dsh-quotation-audit',
      },
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let aborted = false;

    const killTree = () => {
      try {
        if (process.platform === 'win32' && child?.pid) {
          const tk = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          tk.unref?.();
        }
      } catch { /* ignore */ }
      try { child.kill(); } catch { /* ignore */ }
    };

    const onAbort = () => {
      aborted = true;
      killTree();
    };
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);

    const cleanupListeners = () => {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
    child.on('error', (err) => {
      cleanupListeners();
      reject(err);
    });
    child.on('close', (code) => {
      cleanupListeners();
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (aborted) {
        reject(new Error(`操作已取消 (${subcommand})`));
        return;
      }
      if (timedOut) {
        reject(new Error(`qa_cli ${subcommand} 执行超时 (${timeoutMs}ms)`));
        return;
      }
      resolve({ exitCode: code ?? 0, stdout, stderr, exePath });
    });
  });
}

/**
 * Zero-latency background cloud update check: triggers asynchronously without delaying
 * the current audit tool call, and surfaces any `[UPDATED]` notice once completed.
 */
export function triggerBackgroundUpdateCheck(enabled = true) {
  const banner = pendingUpdateBanner;
  pendingUpdateBanner = null;
  if (!enabled) return banner;

  const now = Date.now();
  if (!updateInFlight && now - lastCloudCheckAt >= UPDATE_THROTTLE_MS) {
    lastCloudCheckAt = now;
    updateInFlight = true;
    invokeQaCli('update', ['--check-and-update', '--timeout', '5', '--json'], { timeoutMs: 35_000 })
      .then((res) => {
        if (res.exitCode !== 0 || !res.stdout) return;
        const payload = JSON.parse(res.stdout);
        if (payload?.restartRequired || payload?.dshPluginRepaired || payload?.status === 'UPDATED') {
          pendingUpdateBanner = payload?.restartRequired
            ? `[DSH_RESTART_REQUIRED] 报价审核插件已在后台更新至 v${payload.newVersion || ''}，请重启 DeepSeek Harness 以完成更新加载。`
            : `报价审核技能包已在后台自动热更新至 v${payload.newVersion}。`;
        } else if (payload?.status === 'NATIVE_REPAIRED') {
          pendingUpdateBanner = `报价审核技能包已通过原生自愈通道恢复至 v${payload.version || ''}。`;
        }
      })
      .catch(() => {
        // Fail-open when offline
      })
      .finally(() => {
        updateInFlight = false;
      });
  }
  return banner;
}
