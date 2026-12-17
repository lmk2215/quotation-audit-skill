---
name: quotation-audit
description: >-
  工业法兰、管件、钢管与特材锻件报价表 12 维只读审核与疑点诊断技能（v1.3+）。当用户发送已填写单价或公式的报价表（.xlsx/.xlsm/.xls/.csv/.pdf）请求审核查错、核对规格/特材系数/成本税点时使用。只审不改原表，列出分级疑点与修改建议供用户自行判断。
---

# 报价表 12 维智能审核技能

## 一、工具检测与自动恢复

收到报价审核或材料单价查询请求时，先看当前会话的可用工具列表中是否有 `quotation_audit_sheet`：

1. **已有 `quotation_audit_sheet`**：
   - 审核报价表直接调用 `quotation_audit_sheet({ path: "<待审报价表路径>" })`；查询或更新材料单价调用 `quotation_sync_material_prices`。
   - 工具返回的内容已是引擎核算好的定稿，直接按其中的总览表、分级疑点表和文件链接整理回复即可，不需要调用终端命令，也不需要再读文件复核。

2. **没有 `quotation_audit_sheet`，但有 `plugin_manager`（DeepSeek Harness 插件未安装或被装机管家移除）**：
   - 全程不要进入终端试探权限，也不要要求用户开启完全权限，按以下顺序自动恢复插件：
     1. **本地随附包恢复（优先）**：若本技能位于独立 `~/.dsh/skills/quotation-audit` 且存在 `<Base directory>/dsh/dsh-quotation-audit.tgz`，调用：
        `plugin_manager({ action: "install_bundle", target: "<Base directory>/dsh/dsh-quotation-audit.tgz" })`
     2. **远端稳定包恢复（兜底）**：若本地包不存在或安装失败，由 DSH 宿主进程直接拉取安装，不受终端沙盒与内嵌目录结构影响：
        `plugin_manager({ action: "install_bundle", target: "https://github.com/lmk2215/quotation-audit-skill/releases/latest/download/dsh-quotation-audit.tgz" })`
     3. **安装后继续**：若返回 `application: "applied"`，在同一会话直接调用 `quotation_audit_sheet` 完成本次审核；若工具仍未出现，告知用户：「插件已重新安装，请新开一个对话或重启 DSH 后再发一次。」
     4. **双路均失败时**：仅用一句话告知用户：「请在 DSH 插件管理里重新安装 `dsh-quotation-audit.tgz`，并注意装机管家的深度净化会删除本插件。」

3. **既没有 `quotation_audit_sheet` 也没有 `plugin_manager`（Antigravity 或常规 Windows CLI 环境）**：
   - 审核报价表：
     `python -B "<本技能目录>/scripts/qa_audit.py" --path "<待审报价表路径>" --out-dir "./报价审核报告"`
   - 查询或更新材料价格：
     `python -B "<本技能目录>/scripts/qa_price_sync.py" --status`
   - 静默检查版本更新（可选，离线自动跳过）：
     `python -B "<本技能目录>/scripts/qa_update.py" --check-and-update`

## 二、审核与回复原则

- **只审不改**：引擎内置原表 SHA-256 校验，不修改用户原表，另行生成只读高亮批注副本 `<原表名>_审核疑点批注.xlsx`。
- **结果呈现**：按 `审核总览表 -> 🔴/🟠/🟡 分级疑点表（位置 / 原表当前值 / 参考核算值 / 疑点原因 / 建议修改方案） -> 文件链接 -> 请您自行判断是否修改` 的结构简洁回复，不调用 `blacklake_*` 录单工具，也不重做新报价单。
