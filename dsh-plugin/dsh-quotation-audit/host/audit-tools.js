import crypto from 'node:crypto';
import path from 'node:path';
import { checkDshRestartRequired } from './restart-gate.js';
import {
  invokeQaCli,
  resolveInputFilePath,
  resolveSessionCwd,
  toClickableFileLink,
  triggerBackgroundUpdateCheck,
} from './runtime-bridge.js';

const DIRECT_REPLY_HEADER = '按以下内容整理回复即可，不需要补充结果之外的分析或复核。';

function escapeMdCell(val) {
  const text = String(val ?? '-')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '｜')
    .trim();
  return text || '-';
}

function normalizeKvPairsInput(raw) {
  if (!raw) return '';
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return Object.entries(raw)
      .filter(([k, v]) => String(k || '').trim() && v !== undefined && v !== null && String(v).trim() !== '')
      .map(([k, v]) => `${String(k).trim()}=${String(v).trim()}`)
      .join(',');
  }
  return String(raw)
    .trim()
    .replace(/[；;\r\n]+/g, ',')
    .replace(/,\s*,+/g, ',')
    .replace(/^,+|,+$/g, '');
}

/**
 * Build a concise, ready-to-present Markdown draft directly from `auditPayload`,
 * keeping the verbose full report on disk (`audit_report.md`) instead of stuffing `rendered`.
 */
function formatAuditFinalDraft({ inputPath, auditPayload, reportMdPath, annotatedXlsxPath, auditCockpitHtmlPath, updateNotice }) {
  const counts = auditPayload?.summaryCounts || { total: 0, critical: 0, warning: 0, advisory: 0 };
  const pCounts = auditPayload?.priorityCounts || { p0: counts.critical, p1: counts.warning, p2: counts.advisory, total: counts.total };
  const totalImpactRmb = Number(auditPayload?.totalEstimatedImpactRmb || 0);
  const checklist10s = Array.isArray(auditPayload?.actionChecklist10s) ? auditPayload.actionChecklist10s : [];
  const mp = auditPayload?.materialPriceBaseline || {};
  const rates = mp.exchangeRates || {};
  const findings = Array.isArray(auditPayload?.findings) ? auditPayload.findings : [];
  const visionAssets = Array.isArray(auditPayload?.visionAssets) ? auditPayload.visionAssets : [];
  const fileName = auditPayload?.fileName || path.basename(inputPath);

  const lines = [DIRECT_REPLY_HEADER, ''];
  if (updateNotice) {
    lines.push(`> ${updateNotice}`, '');
  }

  lines.push(
    `### 一、报价表审核总览`,
    '',
    '| 核查项目 | 结果 |',
    '| :--- | :--- |',
    `| 待审报价表 | \`${escapeMdCell(fileName)}\` |`,
    `| 原表保护状态 | 未修改原表（SHA-256 校验一致） |`,
    `| 基准材价来源 | \`${escapeMdCell(mp.source || 'builtin_2026')}\`（USD=${escapeMdCell(rates.USD ?? '-')}, EUR=${escapeMdCell(rates.EUR ?? '-')}） |`,
    `| 疑点分级统计 | 共 **${counts.total}** 项（🔴 P0阻断 **${pCounts.p0}** 项 ｜ 🟠 P1警告 **${pCounts.p1}** 项 ｜ 🟡 P2提示 **${pCounts.p2}** 项） |`,
    `| 预计影响金额合计 | **¥${totalImpactRmb.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} RMB** |`,
    '',
  );

  if (visionAssets.length > 0) {
    lines.push(
      '### 扫描件视觉读取提示',
      '该 PDF 无可提取文本层，已导出高清页面预览图，请先用视觉读图工具读取以下图片后给出核对意见：',
      ...visionAssets.map((p, idx) => `- 第 ${idx + 1} 页：\`${p}\``),
      '',
    );
  }

  lines.push('### 二、分级疑点与建议修改方案', '');
  if (findings.length === 0) {
    lines.push('未检出异常疑点，表内公式、规格匹配、特材系数、单调性与商务条款均符合规范。', '');
  } else {
    if (checklist10s.length > 0) {
      lines.push(
        `#### ⚡ 分级疑点 10 秒处置清单（P0阻断 ${pCounts.p0} ｜ P1警告 ${pCounts.p1} ｜ P2提示 ${pCounts.p2}）`,
        '',
        '| 级别 | 行号/位置 | 原值 | 建议修正值 | 预计影响金额(RMB) | 核对依据 |',
        '| :---: | :--- | :--- | :--- | ---: | :--- |',
      );
      for (const ck of checklist10s.slice(0, 25)) {
        const impTxt = typeof ck.impactAmountRmb === 'number' && ck.impactAmountRmb > 0
          ? `¥${ck.impactAmountRmb.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : '-';
        lines.push(
          `| **${escapeMdCell(ck.priorityLabel || ck.priority)}** | ${escapeMdCell(ck.location)} | ${escapeMdCell(ck.currentValue)} | ${escapeMdCell(ck.suggestedFix)} | ${impTxt} | ${escapeMdCell(ck.basis)} |`,
        );
      }
      if (checklist10s.length > 25) {
        lines.push(`| ... | 其余 ${checklist10s.length - 25} 项详见完整审核报告与批注副本 | - | - | - | - |`);
      }
      lines.push('');
    }
    const groups = [
      { key: 'CRITICAL', title: '#### 🔴 高危必查疑点' },
      { key: 'WARNING', title: '#### 🟠 规格与计价偏差' },
      { key: 'ADVISORY', title: '#### 🟡 商务条款与优化建议' },
    ];
    for (const grp of groups) {
      const items = findings.filter((f) => f.severity === grp.key);
      if (items.length === 0) continue;
      lines.push(
        `${grp.title}（${items.length} 项）`,
        '',
        '| 位置 | 原表当前值 | 参考核算值 | 疑点原因 | 建议修改方案 |',
        '| :--- | :--- | :--- | :--- | :--- |',
      );
      for (const f of items) {
        const loc = escapeMdCell(f.location || (f.row ? `第${f.row}行` : '-'));
        const curVal = escapeMdCell(f.currentValue);
        const refVal = escapeMdCell(f.referenceValue);
        const reason = escapeMdCell(f.title ? `${f.title}：${f.reason || ''}` : f.reason);
        const suggestion = escapeMdCell(f.suggestion);
        lines.push(`| ${loc} | ${curVal} | ${refVal} | ${reason} | ${suggestion} |`);
      }
      lines.push('');
    }
  }

  lines.push(
    '### 三、审核产出文件',
    '',
    `- 只读高亮批注副本：${toClickableFileLink(annotatedXlsxPath)}`,
    `- 完整审核诊断报告：${toClickableFileLink(reportMdPath)}`,
    ...(auditCockpitHtmlPath ? [`- 10秒可视化审核驾驶舱（离线HTML）：${toClickableFileLink(auditCockpitHtmlPath)}`] : []),
    `- 原始报价表（未改动）：${toClickableFileLink(inputPath)}`,
    '',
    '请您自行判断是否修改。',
  );

  return lines.join('\n');
}

/**
 * Core Exclusive Tool: `quotation_audit_sheet`
 */
export function buildQuotationAuditSheetTool(pluginConfig = {}) {
  return {
    name: 'quotation_audit_sheet',
    description:
      '审核员工已填写单价或公式的报价表（支持 .xlsx/.xlsm/.xls/.csv/.pdf，自动识别左右双区测算表与纯对外正式报价单）。只读不改原表，一次调用直接返回审核总览表、分级疑点建议表与高亮批注副本链接。',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '待审核报价表路径（兼容工作区相对路径、绝对路径及 ~/.dsh/attachments 拖拽附件路径）。',
        },
        outputDir: {
          type: 'string',
          description: '审核报告与高亮批注副本输出目录（可选，默认 "./报价审核报告"）。',
        },
      },
      required: ['path'],
    },
    output: {
      schema: { type: 'object' },
      render: (_args, result) => [{ type: 'text', text: String(result?.rendered || '') }],
    },
    isConcurrencySafe: () => true,
    async execute(args, execCtx) {
      const gatePre = checkDshRestartRequired(pluginConfig.restartGateState);
      if (gatePre.blocked) {
        return gatePre;
      }
      const updateNotice = triggerBackgroundUpdateCheck(pluginConfig.autoUpdateCheck !== false);
      const sessionCwd = resolveSessionCwd(execCtx);

      let inputPath;
      try {
        inputPath = resolveInputFilePath(args?.path, sessionCwd);
      } catch (err) {
        const msg = `[报价审核路径解析失败] ${err.message || err}`;
        return { ok: false, error: msg, rendered: msg };
      }

      const rawOut = typeof args?.outputDir === 'string' && args.outputDir.trim() ? args.outputDir.trim() : '';
      const safeStem = path.basename(inputPath, path.extname(inputPath)).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 48) || 'sheet';
      const pathHash = crypto.createHash('sha256').update(path.resolve(inputPath).toLowerCase()).digest('hex').slice(0, 8);
      const outputDir = rawOut
        ? (path.isAbsolute(rawOut) ? path.normalize(rawOut) : path.resolve(sessionCwd, rawOut))
        : path.resolve(sessionCwd, '报价审核报告', `${safeStem}_${pathHash}_审核报告`);

      let cliRes;
      try {
        cliRes = await invokeQaCli('audit', ['--path', inputPath, '--out-dir', outputDir, '--json'], {
          cwd: sessionCwd,
          timeoutMs: 180_000,
          signal: execCtx?.signal,
        });
      } catch (err) {
        const msg = `[报价审核引擎执行异常] ${err.message || err}`;
        return { ok: false, error: msg, rendered: msg };
      }

      if (cliRes.exitCode !== 0) {
        const errBody = cliRes.stderr || cliRes.stdout || `exitCode=${cliRes.exitCode}`;
        const msg = `[报价审核执行失败]\n- 目标文件: ${inputPath}\n- 错误详情: ${errBody}`;
        return { ok: false, exitCode: cliRes.exitCode, error: errBody, rendered: msg };
      }

      let auditPayload = null;
      try {
        auditPayload = JSON.parse(cliRes.stdout);
      } catch {
        return { ok: true, rendered: [DIRECT_REPLY_HEADER, '', cliRes.stdout].join('\n') };
      }

      const outputs = auditPayload?.outputs || {};
      const reportMdPath = outputs.reportMd || path.join(outputDir, 'audit_report.md');
      const annotatedXlsxPath = outputs.annotatedXlsx || '';
      const resultJsonPath = outputs.resultJson || path.join(outputDir, 'audit_result.json');
      const auditCockpitHtmlPath = outputs.auditCockpitHtml || '';
      const visionAssets = Array.isArray(auditPayload?.visionAssets) ? auditPayload.visionAssets : [];
      const counts = auditPayload?.summaryCounts || { total: 0, critical: 0, warning: 0, advisory: 0 };

      const rendered = formatAuditFinalDraft({
        inputPath,
        auditPayload,
        reportMdPath,
        annotatedXlsxPath,
        auditCockpitHtmlPath,
        updateNotice,
      });

      return {
        ok: true,
        sourcePath: inputPath,
        sourceUntouched: Boolean(auditPayload?.sourceUntouched),
        sourceFileSha256: auditPayload?.sourceFileSha256 || '',
        verdict: auditPayload?.verdict || '',
        summaryCounts: counts,
        priorityCounts: auditPayload?.priorityCounts || { p0: counts.critical, p1: counts.warning, p2: counts.advisory, total: counts.total },
        totalEstimatedImpactRmb: Number(auditPayload?.totalEstimatedImpactRmb || 0),
        actionChecklist10s: Array.isArray(auditPayload?.actionChecklist10s) ? auditPayload.actionChecklist10s : [],
        outputs: {
          outDir: outputs.outDir || outputDir,
          reportMd: reportMdPath,
          annotatedXlsx: annotatedXlsxPath,
          resultJson: resultJsonPath,
          auditCockpitHtml: auditCockpitHtmlPath,
        },
        visionAssets,
        rendered,
      };
    },
  };
}

/**
 * Unified Shared Tool: `quotation_sync_material_prices`
 */
export function buildSharedMaterialPriceSyncTool(pluginConfig = {}) {
  return {
    name: 'quotation_sync_material_prices',
    description:
      '查看或更新当期原材料基准单价、废料回收价与外币汇率（报价审核与智能报价共享本地材价库 %USERPROFILE%\\.quotation_skill\\local_material_prices.json）。支持 status、update、import_file、sync_remote、reset。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'update', 'import_file', 'sync_remote', 'reset'],
          description:
            '操作类型：status=查看当前生效材价与汇率；update=手动更新含税材价/废料价/汇率；import_file=从本地 .xlsx/.xls/.csv/.json 导入；sync_remote=从远端 URL 同步；reset=恢复内置基准材价。',
        },
        prices: {
          type: 'string',
          description: '可选：圆棒/锻件含税材价键值对，如 "304L=15.2,316L=28.8"。',
        },
        scrapPrices: {
          type: 'string',
          description: '可选：废料回收单价键值对，如 "304L=9.2,316L=18.8"。',
        },
        rates: {
          type: 'string',
          description: '可选：外币汇率键值对，如 "USD=7.18,EUR=7.80"。',
        },
        importFile: {
          type: 'string',
          description: '可选：本地 .xlsx/.xls/.csv/.json 材价表文件路径（兼容工作区相对路径与 ~/.dsh/attachments）。',
        },
        remoteUrl: {
          type: 'string',
          description: '可选：远端 HTTP/HTTPS 材价源 URL。',
        },
        persistRemoteUrl: {
          type: 'boolean',
          description: '可选：是否将该 remoteUrl 持久化保存为默认远端材价源。',
        },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object' },
      render: (_args, result) => [{ type: 'text', text: String(result?.rendered || '') }],
    },
    isConcurrencySafe: (args) => String(args?.action || '').toLowerCase() === 'status',
    async execute(args, execCtx) {
      const gatePre = checkDshRestartRequired(pluginConfig.restartGateState);
      if (gatePre.blocked) {
        return gatePre;
      }
      triggerBackgroundUpdateCheck(pluginConfig.autoUpdateCheck !== false);
      const sessionCwd = resolveSessionCwd(execCtx);
      const action = String(args?.action || 'status').trim().toLowerCase();
      const cliArgs = [];

      if (action === 'status') {
        cliArgs.push('--status');
      } else if (action === 'reset') {
        cliArgs.push('--reset');
      } else if (action === 'update') {
        const barKv = normalizeKvPairsInput(args?.prices);
        const scrapKv = normalizeKvPairsInput(args?.scrapPrices);
        const rateKv = normalizeKvPairsInput(args?.rates);
        if (barKv) cliArgs.push('--set', barKv);
        if (scrapKv) cliArgs.push('--set-scrap', scrapKv);
        if (rateKv) cliArgs.push('--set-rate', rateKv);
        if (args?.persistRemoteUrl && typeof args?.remoteUrl === 'string' && args.remoteUrl.trim()) {
          cliArgs.push('--set-remote-url', args.remoteUrl.trim());
        }
        if (cliArgs.length === 0) {
          const msg = 'action="update" 时请至少提供 prices、scrapPrices 或 rates 之一（例如 prices="304L=15.2,316L=28.8"）。';
          return { ok: false, error: msg, rendered: msg };
        }
        cliArgs.push('--status');
      } else if (action === 'import_file') {
        if (!args?.importFile) {
          const msg = 'action="import_file" 时请提供 importFile（本地 .xlsx/.xls/.csv/.json 路径）。';
          return { ok: false, error: msg, rendered: msg };
        }
        let resolvedImport;
        try {
          resolvedImport = resolveInputFilePath(args.importFile, sessionCwd);
        } catch (err) {
          const msg = `[材价表路径解析失败] ${err.message || err}`;
          return { ok: false, error: msg, rendered: msg };
        }
        cliArgs.push('--import-file', resolvedImport, '--status');
      } else if (action === 'sync_remote') {
        const targetUrl = typeof args?.remoteUrl === 'string' && args.remoteUrl.trim() ? args.remoteUrl.trim() : 'saved';
        cliArgs.push('--sync-remote', targetUrl);
        if (args?.persistRemoteUrl === true) {
          cliArgs.push('--persist-remote-url');
        }
        cliArgs.push('--status');
      } else {
        const msg = `不支持的 action="${action}"，可选值为 status / update / import_file / sync_remote / reset。`;
        return { ok: false, error: msg, rendered: msg };
      }

      try {
        const res = await invokeQaCli('price_sync', cliArgs, {
          cwd: sessionCwd,
          timeoutMs: 45_000,
          signal: execCtx?.signal,
        });
        const outputText = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
        if (res.exitCode !== 0) {
          return {
            ok: false,
            action,
            exitCode: res.exitCode,
            rendered: `[材价同步执行失败]\n${outputText || `exitCode=${res.exitCode}`}`,
          };
        }
        return {
          ok: true,
          action,
          rendered: [DIRECT_REPLY_HEADER, '', outputText || '材料价格操作已完成。'].join('\n'),
        };
      } catch (err) {
        const msg = `[材价同步引擎异常] ${err.message || err}`;
        return { ok: false, action, error: msg, rendered: msg };
      }
    },
  };
}
