# `dsh-quotation-audit` — 工业报价表 12 维智能深度审核 DeepSeek Harness 原生宿主插件

> **闭源专有组件声明**：本插件封装了原生编译的闭源报价审核引擎（`runtime/bin/qa_cli.exe` + `runtime/bin/qa_bundle.dat`），供授权员工在 DeepSeek Harness (`dsh`) 中零沙盒阻碍地完成多维报价体检。

## 核心特性

1. **进程内特权执行，彻底免除 `sandbox-local` 终端拦截**：
   - 通过 `ctx.tools.register` 在 Node 宿主进程内直接驱动自包含闭源引擎 `runtime/bin/qa_cli.exe`，无需智能体在受限终端运行任何 Python 脚本。
   - **单次调用拿全报告**：`quotation_audit_sheet` 一次性返回 `audit_report.md` 全文、原表 `SHA-256` 零篡改回执与 `<原表名>_审核疑点批注.xlsx` 路径。
2. **三技能任意组合零冲突（黑湖 + 报价审核 + 智能报价）**：
   - 独立命名空间 `dsh-quotation-audit` / `quotation-audit-host` / `dsh-quotation-audit:routing-contract`，不挂全局拦截钩子，不开冲突端口；
   - 通过 `Symbol.for('mtsco.dsh.sharedMaterialPriceTool.v1')` 实现共享材价工具 `quotation_sync_material_prices` 的**动态单实例主备去重与毫秒级热接管**；
   - 温和兼容 `dsh-thinking-levels`：仅在当前推理档位为 `off / minimal / low` 时提升至 `high`，绝不覆盖用户手动设定的 `medium / high / xhigh / max`。
3. **自包含 `.tgz` 与一键幂等安装双支持**：
   - 支持直接在 DeepSeek Harness 插件面板导入 `dsh-quotation-audit-1.1.0.tgz`（内含 `runtime/bin/` 完整闭源运行时）；
   - 或运行 `scripts/install-dsh-plugin.ps1` 自动完成 `desktop` 与 `acp` 双环境挂载。

## 快速安装

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-dsh-plugin.ps1
```
