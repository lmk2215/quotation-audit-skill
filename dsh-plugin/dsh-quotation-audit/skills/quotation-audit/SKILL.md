---
name: quotation-audit
description: >-
  工业法兰、管件、钢管与特材锻件报价表 12 维智能深度审核与疑点诊断技能（v1.1+ 原生宿主插件版）。当员工将已填写单价或公式的报价表（.xlsx/.xlsm/.xls/.csv/.pdf）放入对话框要求审核查错、核对规格/密度/税点/成本时激活。在 DeepSeek Harness 中直接调用进程内原生工具 `quotation_audit_sheet`（单次调用即返回完整分级报告、原表 SHA-256 零篡改回执与高亮批注副本路径，无需调用受限终端脚本！），严格遵循「只审不改、列出疑点与建议修改方案、由员工自行判断」原则。
---

# 工业报价表 12 维智能深度审核技能（DeepSeek Harness 原生宿主版 v1.1+）

## 一、快速执行准则（免受限沙盒终端）

1. **直接调用宿主原生工具，跳过受限终端脚本**：
   - 本环境已挂载进程内特权工具 **`quotation_audit_sheet`** 与 **`quotation_sync_material_prices`**（内置 26,360 条标准产品基准库与后台自动云端热更新）。
   - **严禁**在受限沙盒终端里运行 `find-plugins.py`、`inventory.py`、`kb.py` 或手动执行 `python .../qa_update.py`，直接调用原生工具即可一次拿全结果！
   - **严禁越界误调**：审核已填报价表时，**切勿**调用黑湖录单工具（`blacklake_*`）或重新生成新报价单的工具。
2. **核心业务铁律：只审不改、把最终裁决权交给员工**：
   - 原生工具内置原表 `SHA-256` 前后一致性保护（`sourceUntouched: true`），绝不覆写或改动员工原始报价表。
   - 工业报价受客户关系、库存尾料、战略抢单等因素影响，汇报时须按 `🔴 高危必查疑点` → `🟠 规格与计价偏差` → `🟡 商务条款与优化建议` 清晰展示每条疑点的**【位置】、【原表当前值】、【参考核算值】、【疑点原因】与【建议修改方案】**，明确提示**由员工自行核实判断决定是否修改**。

---

## 二、原生工具标准用法

### 1. 审核员工已填写的报价表：`quotation_audit_sheet`

当员工拖入或指定待审核报价表（支持 `.xlsx`、`.xlsm`、`.xls`、`.csv`、`.pdf`，自动识别「左侧客户询价区 + 员工报价列 + 右侧内部查表/手算区」或「纯对外正式报价单」）：

- **调用参数**：
  - `path`（必填）：待审报价表路径（原生兼容工作区相对路径、绝对路径及 `~/.dsh/attachments` 拖拽附件路径）。
  - `outputDir`（可选）：审核报告与高亮批注副本输出目录，默认 `"./报价审核报告"`。
- **单次返回内容**：
  - 工具一次返回完整 `audit_report.md` 12 维分级审核报告全文、原表 `SHA-256` 零篡改校验回执、`audit_result.json` 路径及只读高亮副本 `<原表名>_审核疑点批注.xlsx` 路径（无需再次读文件）。
  - 若遇到无文本层的纯扫描图片版 PDF，工具会自动渲染 150 DPI 页面图像并返回 PNG 路径，届时按提示使用视觉读图工具查阅页面后结合基准材价给出人工辅助审核意见。

### 2. 查看或同步当期原材料基准单价：`quotation_sync_material_prices`

与智能报价技能共享同一份本地材价库（`%USERPROFILE%\.quotation_skill\local_material_prices.json`）：

- 查看当前生效材价与汇率：`{ "action": "status" }`
- 口头更新圆棒含税价 / 废料价 / 汇率：`{ "action": "update", "prices": "304L=15.2,316L=28.8", "scrapPrices": "304L=9.2", "rates": "USD=7.18" }`
- 导入本地材价表（`.xlsx/.xls/.csv/.json`）：`{ "action": "import_file", "importFile": "./当日材价表.xlsx" }`
- 从远端 URL 同步材价：`{ "action": "sync_remote", "remoteUrl": "https://...", "persistRemoteUrl": true }`
- 恢复内置 2026 标准基准材价：`{ "action": "reset" }`
