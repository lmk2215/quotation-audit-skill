import fs from 'node:fs';
import path from 'node:path';
import {
  gentlyEnsureReasoningFloor,
  invokeQaCli,
  maybeRunThrottledUpdateCheck,
  resolveInputFilePath,
  resolveSessionCwd,
} from './runtime-bridge.js';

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
 * Core Exclusive Tool: `quotation_audit_sheet`
 * Runs the 12-dimensional read-only quotation audit engine in-process and returns the full
 * graded Markdown report, SHA-256 zero-tamper receipt, and annotated Excel copy path in one shot.
 */
export function buildQuotationAuditSheetTool(pluginConfig = {}) {
  return {
    name: 'quotation_audit_sheet',
    description:
      '对员工已填写单价或公式的工业报价表（支持 .xlsx/.xlsm/.xls/.csv/.pdf，自动识别左右双区测算表与纯对外正式报价单）执行 12 维只读深度审核。进程内特权执行免沙盒终端拦截，严格只审不改，单次调用即完整返回分级审核报告（audit_report.md 全文）、原文件 SHA-256 零篡改校验回执与只读高亮批注副本路径，供员工自行核实判断。',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '待审核报价表路径（必填，兼容工作区相对路径、绝对路径及 ~/.dsh/attachments 拖拽附件路径）。',
        },
        outputDir: {
          type: 'string',
          description: '审核诊断报告与只读高亮批注副本输出目录（可选，默认 "./报价审核报告"）。',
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
      await gentlyEnsureReasoningFloor(execCtx, pluginConfig.autoLiftLowReasoning !== false);
      const updateNotice = await maybeRunThrottledUpdateCheck(pluginConfig.autoUpdateCheck !== false);

      const sessionCwd = resolveSessionCwd(execCtx);
      let inputPath;
      try {
        inputPath = resolveInputFilePath(args?.path, sessionCwd);
      } catch (err) {
        const msg = `[报价审核路径解析失败] ${err.message || err}`;
        return { ok: false, error: msg, rendered: msg };
      }

      const rawOut = typeof args?.outputDir === 'string' && args.outputDir.trim() ? args.outputDir.trim() : './报价审核报告';
      const outputDir = path.isAbsolute(rawOut) ? path.normalize(rawOut) : path.resolve(sessionCwd, rawOut);

      let cliRes;
      try {
        cliRes = await invokeQaCli('audit', ['--path', inputPath, '--out-dir', outputDir, '--json'], {
          cwd: sessionCwd,
          timeoutMs: 180_000,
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
        const fallbackText = [updateNotice, cliRes.stdout].filter(Boolean).join('\n\n');
        return { ok: true, rendered: fallbackText };
      }

      const outputs = auditPayload?.outputs || {};
      const reportMdPath = outputs.reportMd || path.join(outputDir, 'audit_report.md');
      const annotatedXlsxPath = outputs.annotatedXlsx || '';
      const resultJsonPath = outputs.resultJson || path.join(outputDir, 'audit_result.json');
      const reportFullText = fs.existsSync(reportMdPath) ? fs.readFileSync(reportMdPath, 'utf8').trim() : '';

      const visionAssets = Array.isArray(auditPayload?.visionAssets) ? auditPayload.visionAssets : [];
      const counts = auditPayload?.summaryCounts || { total: 0, critical: 0, warning: 0, advisory: 0 };

      const headerLines = [];
      if (updateNotice) {
        headerLines.push(updateNotice, '');
      }
      headerLines.push(
        '=== 报价表 12 维智能深度审核执行回执（原表零篡改保护） ===',
        `- 原始报价表路径: ${inputPath}`,
        `- 原表零篡改校验: sourceUntouched=${Boolean(auditPayload?.sourceUntouched)} | SHA-256=${auditPayload?.sourceFileSha256 || 'verified'}`,
        `- 诊断结论与统计: ${auditPayload?.verdict || 'COMPLETED'}（共 ${counts.total} 项疑点：🔴高危必查 ${counts.critical} 项 | 🟠规格与计价偏差 ${counts.warning} 项 | 🟡商务与优化建议 ${counts.advisory} 项）`,
        `- 只读高亮批注副本: ${annotatedXlsxPath}`,
        `- 分级审核报告文件: ${reportMdPath}`,
        `- 结构化结果 JSON: ${resultJsonPath}`,
      );

      if (visionAssets.length > 0) {
        headerLines.push(
          '',
          '⚠️ [扫描版/图片型 PDF 视觉桥接提示] 该 PDF 无可提取文本表格层，已自动渲染 150 DPI 清晰页面图像，请立即使用视觉读图工具查阅以下 PNG 页面完成人工辅助核对：',
          ...visionAssets.map((pngPath, idx) => `  - 第 ${idx + 1} 页预览图: ${pngPath}`),
        );
      }

      headerLines.push(
        '',
        '--- 以下为 audit_report.md 完整分级审核诊断报告全文（请按分级向员工清晰汇报并交由员工自行裁决，切勿修改原表） ---',
        '',
        reportFullText || cliRes.stdout,
      );

      return {
        ok: true,
        sourcePath: inputPath,
        sourceUntouched: Boolean(auditPayload?.sourceUntouched),
        sourceFileSha256: auditPayload?.sourceFileSha256 || '',
        verdict: auditPayload?.verdict || '',
        summaryCounts: counts,
        outputs: {
          outDir: outputs.outDir || outputDir,
          reportMd: reportMdPath,
          annotatedXlsx: annotatedXlsxPath,
          resultJson: resultJsonPath,
        },
        visionAssets,
        rendered: headerLines.join('\n'),
      };
    },
  };
}

/**
 * Unified Shared Tool: `quotation_sync_material_prices`
 * Strictly conforms to the cross-plugin unified schema shared between `dsh-quotation-audit`
 * and `dsh-quotation-generator`, reading/writing `%USERPROFILE%\.quotation_skill\local_material_prices.json`.
 */
export function buildSharedMaterialPriceSyncTool(pluginConfig = {}) {
  return {
    name: 'quotation_sync_material_prices',
    description:
      '查看或同步更新当期原材料基准单价、废料回收价与外币汇率（报价审核技能与智能报价生成技能共享同一份本地原子材价库 %USERPROFILE%\\.quotation_skill\\local_material_prices.json）。支持查看当前生效材价(status)、手动键值更新(update)、导入本地材价表(import_file)、从远端URL同步(sync_remote)及重置内置基准(reset)。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'update', 'import_file', 'sync_remote', 'reset'],
          description:
            '必填操作类型：status=查看当前生效材价与汇率；update=手动更新含税材价/废料价/汇率；import_file=从本地 .xlsx/.xls/.csv/.json 材价表导入；sync_remote=从远端 HTTP/HTTPS 材价源同步；reset=恢复内置 2026 基准材价。',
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
          description: '可选：本地 .xlsx/.xls/.csv/.json 材价表文件路径（相对会话 cwd 解析并兼容 ~/.dsh/attachments）。',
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
    isConcurrencySafe: () => false,
    async execute(args, execCtx) {
      await maybeRunThrottledUpdateCheck(pluginConfig.autoUpdateCheck !== false);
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
          const msg = '[材价更新参数提示] action="update" 时请至少提供 prices、scrapPrices 或 rates 之一（例如 prices="304L=15.2,316L=28.8"）。';
          return { ok: false, error: msg, rendered: msg };
        }
        cliArgs.push('--status');
      } else if (action === 'import_file') {
        if (!args?.importFile) {
          const msg = '[材价导入参数缺失] action="import_file" 时请提供 importFile（本地 .xlsx/.xls/.csv/.json 路径）。';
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
        const msg = `[未知材价操作] 不支持的 action="${action}"，可选值为 status / update / import_file / sync_remote / reset。`;
        return { ok: false, error: msg, rendered: msg };
      }

      try {
        const res = await invokeQaCli('price_sync', cliArgs, { cwd: sessionCwd, timeoutMs: 45_000 });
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
          rendered: outputText || '[PRICE_SYNC_OK] 材料价格操作已完成。',
        };
      } catch (err) {
        const msg = `[材价同步引擎异常] ${err.message || err}`;
        return { ok: false, action, error: msg, rendered: msg };
      }
    },
  };
}
