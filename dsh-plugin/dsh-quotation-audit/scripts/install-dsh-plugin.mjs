#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_SRC_DIR = path.resolve(SCRIPT_DIR, '..');
const PLUGIN_ID = 'dsh-quotation-audit';
const SKILL_ID = 'quotation-audit';
const PROFILES = ['desktop', 'acp'];

const INVENTORY_ROW =
  '| 报价表 12 维智能审核套件 | dsh-quotation-audit | 工业法兰、管件、钢管与特材锻件报价表 12 维只读深度审核原生宿主插件（进程内特权执行、零篡改校验、高亮批注副本、共享材价协同） | 报价审核、审价、查错、核价、公式错误、特材密度、税点、法兰、管件、钢管、quotation-audit | 常开 |';

function parseCliFlags(argv) {
  const flags = {
    uninstall: false,
    repair: false,
    restartDesktop: false,
    dshHome: process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(os.homedir(), '.dsh'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--uninstall') {
      flags.uninstall = true;
    } else if (arg === '--repair') {
      flags.repair = true;
    } else if (arg === '--restart-desktop') {
      flags.restartDesktop = true;
    } else if (arg === '--dsh-home' && argv[i + 1]) {
      flags.dshHome = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return flags;
}

function sleepSync(ms) {
  const buf = new SharedArrayBuffer(4);
  const arr = new Int32Array(buf);
  Atomics.wait(arr, 0, 0, ms);
}

function withDshInstallLock(dshHome, fn) {
  fs.mkdirSync(dshHome, { recursive: true });
  const lockDir = path.join(dshHome, '.mtsco-plugin-installer.lock');
  const deadline = Date.now() + 20_000;
  let acquired = false;

  while (Date.now() < deadline) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'owner.txt'), `${PLUGIN_ID}:${process.pid}:${Date.now()}`, 'utf8');
      acquired = true;
      break;
    } catch {
      try {
        const st = fs.statSync(lockDir);
        if (Date.now() - st.mtimeMs > 25_000) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // Lock just released
      }
      sleepSync(120 + Math.floor(Math.random() * 120));
    }
  }

  try {
    return fn();
  } finally {
    if (acquired) {
      try {
        fs.rmSync(lockDir, { recursive: true, force: true });
      } catch {
        // Ignore lock cleanup failure
      }
    }
  }
}

function atomicWriteText(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');

  let lastErr = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      lastErr = err;
      sleepSync(80 * (attempt + 1));
    }
  }
  try {
    fs.copyFileSync(tmpPath, targetPath);
    fs.rmSync(tmpPath, { force: true });
  } catch {
    throw lastErr;
  }
}

function copyTreeClean(srcDir, destDir) {
  if (path.resolve(srcDir).toLowerCase() === path.resolve(destDir).toLowerCase()) {
    return;
  }
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const ent of entries) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name.endsWith('.tmp') || ent.name.endsWith('.old')) {
      continue;
    }
    const s = path.join(srcDir, ent.name);
    const d = path.join(destDir, ent.name);
    if (ent.isDirectory()) {
      copyTreeClean(s, d);
    } else if (ent.isFile()) {
      const tmp = `${d}.${process.pid}.upd`;
      fs.copyFileSync(s, tmp);
      try {
        fs.renameSync(tmp, d);
      } catch {
        const aside = `${d}.${process.pid}.old`;
        try {
          if (fs.existsSync(aside)) fs.rmSync(aside, { force: true });
          if (fs.existsSync(d)) fs.renameSync(d, aside);
          fs.renameSync(tmp, d);
          if (fs.existsSync(aside)) fs.rmSync(aside, { force: true });
        } catch {
          fs.copyFileSync(s, d);
          if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
        }
      }
    }
  }
}

function ensureJunctionOrSymlink(linkPath, targetDir) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    const lst = fs.lstatSync(linkPath);
    if (lst.isSymbolicLink() || lst.isDirectory()) {
      fs.rmSync(linkPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(linkPath);
    }
  } catch {
    // Link does not exist yet
  }
  fs.symlinkSync(targetDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

function patchProfilePackageJson(profileDir, pluginDestDir, uninstall) {
  const pkgPath = path.join(profileDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return { profileDir, skipped: true };
  }

  const raw = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(raw);
  pkg.dsh = pkg.dsh && typeof pkg.dsh === 'object' ? pkg.dsh : {};
  pkg.dsh.profile = pkg.dsh.profile && typeof pkg.dsh.profile === 'object' ? pkg.dsh.profile : {};
  const bundles = Array.isArray(pkg.dsh.profile.bundles) ? [...pkg.dsh.profile.bundles] : [];
  const deps = pkg.dependencies && typeof pkg.dependencies === 'object' ? { ...pkg.dependencies } : {};

  const linkPath = path.join(profileDir, 'node_modules', PLUGIN_ID);

  if (uninstall) {
    pkg.dsh.profile.bundles = bundles.filter((b) => b !== PLUGIN_ID);
    delete deps[PLUGIN_ID];
    pkg.dependencies = deps;
    atomicWriteText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    try {
      fs.rmSync(linkPath, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
    return { profileDir, action: 'uninstalled' };
  }

  if (!bundles.includes(PLUGIN_ID)) {
    bundles.push(PLUGIN_ID);
  }
  pkg.dsh.profile.bundles = bundles;
  deps[PLUGIN_ID] = `file:../../plugins/${PLUGIN_ID}`;
  pkg.dependencies = deps;

  atomicWriteText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  ensureJunctionOrSymlink(linkPath, pluginDestDir);
  return { profileDir, action: 'installed' };
}

function syncPluginInventoryMd(dshHome, uninstall) {
  const invPath = path.join(dshHome, 'plugin-inventory.md');
  if (!fs.existsSync(invPath)) {
    return { updated: false, reason: 'not_found' };
  }

  const original = fs.readFileSync(invPath, 'utf8');
  const useCrLf = original.includes('\r\n');
  const lines = original.replace(/\r\n/g, '\n').split('\n');

  const filtered = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) return true;
    const cols = trimmed.split('|').map((c) => c.trim());
    return cols[2] !== PLUGIN_ID;
  });

  if (!uninstall) {
    const mandatoryIdx = filtered.findIndex((l) => l.trim().startsWith('## 必选插件'));
    if (mandatoryIdx >= 0) {
      let insertAt = -1;
      for (let i = mandatoryIdx + 1; i < filtered.length; i += 1) {
        const t = filtered[i].trim();
        if (t.startsWith('## ')) {
          insertAt = i;
          while (insertAt > mandatoryIdx + 1 && filtered[insertAt - 1].trim() === '') {
            insertAt -= 1;
          }
          break;
        }
        if (t.startsWith('|')) {
          insertAt = i + 1;
        }
      }
      if (insertAt < 0) {
        insertAt = filtered.length;
      }
      filtered.splice(insertAt, 0, INVENTORY_ROW);
    } else {
      filtered.push('', '## 必选插件（常开）', '', '| 名称 | 包名 | 简介 | 关键词 | 默认 |', '|---|---|---|---|---|', INVENTORY_ROW);
    }
  }

  const finalContent = filtered.join(useCrLf ? '\r\n' : '\n');
  if (finalContent !== original) {
    atomicWriteText(invPath, finalContent);
  }
  return { updated: true };
}

function syncStandaloneDshSkill(dshHome, pluginDestDir, uninstall) {
  const skillDestDir = path.join(dshHome, 'skills', SKILL_ID);
  if (uninstall) {
    try {
      fs.rmSync(skillDestDir, { recursive: true, force: true });
    } catch {
      // Ignore removal failure
    }
    return { skillDestDir, action: 'removed' };
  }

  const repoSiblingSkill = path.resolve(PLUGIN_SRC_DIR, '..', '..', SKILL_ID);
  if (fs.existsSync(path.join(repoSiblingSkill, 'SKILL.md')) && fs.existsSync(path.join(repoSiblingSkill, 'bin', 'qa_cli.exe'))) {
    copyTreeClean(repoSiblingSkill, skillDestDir);
  } else {
    // Fallback for standalone `.tgz` installs: assemble `~/.dsh/skills/quotation-audit` from bundled runtime + SKILL.md
    fs.mkdirSync(path.join(skillDestDir, 'bin'), { recursive: true });
    const runtimeBin = path.join(pluginDestDir, 'runtime', 'bin');
    if (fs.existsSync(runtimeBin)) {
      copyTreeClean(runtimeBin, path.join(skillDestDir, 'bin'));
    }
    const bundledSkillMd = path.join(pluginDestDir, 'skills', SKILL_ID, 'SKILL.md');
    if (fs.existsSync(bundledSkillMd)) {
      fs.copyFileSync(bundledSkillMd, path.join(skillDestDir, 'SKILL.md'));
    }
    const runtimeVer = path.join(pluginDestDir, 'runtime', 'VERSION.json');
    if (fs.existsSync(runtimeVer)) {
      fs.copyFileSync(runtimeVer, path.join(skillDestDir, 'VERSION.json'));
    }
  }

  // Ensure `~/.dsh/skills/quotation-audit/dsh/dsh-quotation-audit.tgz` is present for offline self-healing
  const skillTgzDest = path.join(skillDestDir, 'dsh', `${PLUGIN_ID}.tgz`);
  if (!fs.existsSync(skillTgzDest)) {
    const parentDir = path.resolve(PLUGIN_SRC_DIR, '..');
    const stableTgzCand = path.join(parentDir, `${PLUGIN_ID}.tgz`);
    if (fs.existsSync(stableTgzCand)) {
      fs.mkdirSync(path.dirname(skillTgzDest), { recursive: true });
      fs.copyFileSync(stableTgzCand, skillTgzDest);
    }
  }

  return { skillDestDir, hasSelfHealTgz: fs.existsSync(skillTgzDest) };
}

function maybeRestartDshDesktop(restartRequested) {
  if (!restartRequested || process.platform !== 'win32') {
    return false;
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  // Compatible with unpacked DSH 0.3+ install locations (zero reliance on legacy app.asar)
  const candidates = [
    path.join(localAppData, 'Programs', 'deepseek-harness', 'DeepSeek Harness.exe'),
    path.join(localAppData, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    'D:\\DeepSeek Harness\\DeepSeek Harness.exe',
    'C:\\Program Files\\DeepSeek Harness\\DeepSeek Harness.exe',
  ];
  const exe = candidates.find((p) => fs.existsSync(p));
  spawnSync('taskkill', ['/F', '/IM', 'DeepSeek Harness.exe'], { windowsHide: true, stdio: 'ignore' });
  if (exe) {
    spawnSync('cmd.exe', ['/c', 'start', '""', exe], { windowsHide: true, stdio: 'ignore' });
    return true;
  }
  return false;
}

function main() {
  const flags = parseCliFlags(process.argv.slice(2));
  const pluginDestDir = path.join(flags.dshHome, 'plugins', PLUGIN_ID);

  const summary = withDshInstallLock(flags.dshHome, () => {
    if (!flags.uninstall) {
      const runtimeBinDir = path.join(PLUGIN_SRC_DIR, 'runtime', 'bin');
      const siblingBinDir = path.resolve(PLUGIN_SRC_DIR, '..', '..', SKILL_ID, 'bin');
      if (!fs.existsSync(path.join(runtimeBinDir, 'qa_cli.exe')) && fs.existsSync(path.join(siblingBinDir, 'qa_cli.exe'))) {
        copyTreeClean(siblingBinDir, runtimeBinDir);
      }
      copyTreeClean(PLUGIN_SRC_DIR, pluginDestDir);
    }

    const profileResults = PROFILES.map((prof) =>
      patchProfilePackageJson(path.join(flags.dshHome, 'profiles', prof), pluginDestDir, flags.uninstall),
    );
    const skillResult = syncStandaloneDshSkill(flags.dshHome, pluginDestDir, flags.uninstall);
    const invResult = syncPluginInventoryMd(flags.dshHome, flags.uninstall);

    if (flags.uninstall) {
      try {
        fs.rmSync(pluginDestDir, { recursive: true, force: true });
      } catch {
        // Ignore removal error
      }
    }

    return {
      pluginId: PLUGIN_ID,
      mode: flags.uninstall ? 'uninstall' : flags.repair ? 'repair' : 'install',
      dshHome: flags.dshHome,
      pluginDestDir,
      profiles: profileResults,
      skill: skillResult,
      inventory: invResult,
    };
  });

  const restarted = maybeRestartDshDesktop(flags.restartDesktop);
  console.log(
    JSON.stringify(
      {
        status: flags.uninstall ? 'UNINSTALLED' : flags.repair ? 'REPAIRED' : 'INSTALLED',
        restartedDesktop: restarted,
        ...summary,
      },
      null,
      2,
    ),
  );
}

main();
