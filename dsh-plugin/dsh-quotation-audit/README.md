# `dsh-quotation-audit` — 报价表 12 维智能审核 DeepSeek Harness 原生宿主插件 (v1.3+)

> **闭源专有组件声明**：本插件封装了原生编译的闭源报价审核引擎（`runtime/bin/qa_cli.exe` + `runtime/bin/qa_bundle.dat`），适配 DeepSeek Harness `0.3.0+`，在宿主进程内直接完成报价表 12 维核算，不受工作区终端沙盒限制。

## 核心特性

1. **进程内直连与精简定稿输出（适配 DSH 0.3+）**：
   - 注册原生工具 `quotation_audit_sheet`（支持多文件并行审核），一次调用直接返回**可直接转述的精简结论**（审核总览表 → `🔴/🟠/🟡` 分级疑点与修改建议表 → 只读高亮批注副本与报告链接 → 由用户自行判断）；
   - 完全尊重用户在 DSH 中选择的推理档位，不强行改档位，不挂全局拦截器。
2. **三技能任意组合零冲突（黑湖 + 报价审核 + 智能报价）**：
   - 独立命名空间 `dsh-quotation-audit` / `quotation-audit-host`；
   - 通过 `Symbol.for('mtsco.dsh.sharedMaterialPriceTool.v1')` 实现共享材价工具 `quotation_sync_material_prices` 的动态单实例主备协同与热接管。
3. **装机管家误删自动恢复与 `-Repair` 一键修复**：
   - 第三方插件「装机管家 (`dsh-starter-suite`)」的「深度净化」功能会移除所有非白名单社区插件。
   - 若插件被移除，在对话中正常发送报价审核请求时，技能会自动通过 `plugin_manager` 从本地缓存包（`~/.dsh/skills/quotation-audit/dsh/dsh-quotation-audit.tgz`）或远端稳定地址（`https://github.com/lmk2215/quotation-audit-skill/releases/latest/download/dsh-quotation-audit.tgz`）恢复安装；也可随时在终端运行 `-Repair` 一键重挂：

## 安装与修复命令

```powershell
# 首次安装
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-dsh-plugin.ps1

# 被装机管家「深度净化」移除后一键恢复（重新挂载 desktop + acp，不影响其他插件）
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-dsh-plugin.ps1 -Repair
```
