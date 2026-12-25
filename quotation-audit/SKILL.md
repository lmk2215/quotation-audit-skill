---
name: quotation-audit
description: >-
  工业法兰、管件、钢管与特材锻件报价表 12 维只读审核与疑点诊断技能（闭源二进制版 v1.3+，适配 DeepSeek Harness 0.3+ 原生插件与 Antigravity/CLI）。当用户将填写好的报价表（.xlsx/.xlsm/.xls/.csv/.pdf）放入对话框请求审核查错、核对规格/特材系数/成本税点时使用。只审不改原表，列出分级疑点、建议修改方案与只读高亮批注副本供用户自行判断。
---

# 报价表 12 维智能审核与疑点诊断技能（v1.3+）

## 一、工具检测与自动恢复

收到报价表审核或材料单价查询请求时，先看当前会话的可用工具列表中是否有 `quotation_audit_sheet`：

1. **已有 `quotation_audit_sheet`（DeepSeek Harness 原生插件已挂载）**：
   - 审核报价表直接调用 `quotation_audit_sheet({ path: "<待审报价表路径>" })`；查询或更新材料单价直接调用 `quotation_sync_material_prices`。
   - 工具返回内容已是引擎完成 12 维核算后的完整定稿（且后台已静默检查版本更新），直接按其中的审核总览表、分级疑点表与文件链接整理回复即可，不需要调用终端命令，也不需要再读取文件逐格复核。

2. **没有 `quotation_audit_sheet`，但有 `plugin_manager`（DeepSeek Harness 插件未安装或被装机管家移除）**：
   - 全程不要进入终端试探权限，也不要要求用户开启完全权限，按以下顺序自动恢复插件：
     1. **本地随附包恢复**：取本技能 `<skill_resources>` 中的 `Base directory` 绝对路径，拼接 `/dsh/dsh-quotation-audit.tgz`，调用：
        `plugin_manager({ action: "install_bundle", target: "<Base directory>/dsh/dsh-quotation-audit.tgz" })`
     2. **远端稳定包恢复**：若本地包不存在或安装失败，调用（由 DSH 宿主进程直接下载安装，不受终端沙盒限制）：
        `plugin_manager({ action: "install_bundle", target: "https://github.com/lmk2215/quotation-audit-skill/releases/latest/download/dsh-quotation-audit.tgz" })`
     3. **安装/更新待重启硬门禁**：若返回 `application: "applied"` 且未提示待重启，可直接调用 `quotation_audit_sheet`；若返回 `restart-required`、工具未出现、或任意工具/更新脚本返回 `[DSH_RESTART_REQUIRED]`，**必须立即拒绝执行本次审核请求**，明确告知用户：「插件已更新或重新安装，请完全退出并重新启动 DeepSeek Harness 完成插件重载后再重新发起请求」（重启完成前严禁通过终端脚本绕过）。
     4. **双路均失败时**：仅用一句话告知用户：「请在 DSH 插件管理里重新安装 `dsh-quotation-audit.tgz`，并注意装机管家的深度净化会删除本插件。」

3. **既没有 `quotation_audit_sheet` 也没有 `plugin_manager`（Google Antigravity 或常规 Windows CLI 环境）**：
   - 可先运行一次版本检查与自动热更新（离线自动跳过，不覆盖本地自定义材价；若本机装有 DSH 且插件缺失还会自动修复挂载）：
     ```bash
     python -B "<本技能目录>/scripts/qa_update.py" --check-and-update
     ```
     若输出包含 `[UPDATED]`，重新读取更新后的 `SKILL.md` 并简要告知用户本次升级要点。
   - 调用 12 维审核引擎（支持 `.xlsx`、`.xlsm`、`.xls`、`.csv`、`.pdf`）：
     ```bash
     python -B "<本技能目录>/scripts/qa_audit.py" --path "<待审报价表路径>" --out-dir "<输出目录，如 ./报价审核报告>"
     ```

---

## 二、审核覆盖范围与回复原则

1. **只审不改原表**：
   - 引擎内置原文件 `SHA-256` 前后一致性校验（`sourceUntouched: true`），不修改用户原始报价表，另行生成只读高亮批注副本 `<原表名>_审核疑点批注.xlsx`、结构化报告 `audit_report.md` 与 `audit_result.json`。
   - 审核已填写报价表时，不调用 `blacklake_*` 录单工具，也不重做新报价单。
2. **12 维分级核算内容**：
   - `🔴 高危必查疑点`：Excel 公式错误（`#REF!/#DIV/0!/#VALUE!/#NAME?` 及正式报价列 `#N/A`）、串行错位引用、单价×数量≠合价、`SUM/SUBTOTAL` 汇总漏行/错列、高价材质误按低价材质算（如 `316L` 按 `304L`）、特材（`F53/F55/F44/904L/625/825/800/600/400/Alloy20/C276/白铜`）漏乘企业标准重量系数或钛材漏乘 `4.51/7.93`、对外含税报价低于保本底价/漏除 `0.87` 开票税点/少打零笔误、同表大口径/高压/厚壁单价倒挂、计价单位错配（`FT` 英尺 vs `M` 米差 3.28 倍、`M` vs `6m/支` 差 6 倍、孔板法兰 `SET` 套漏 `×2`）；
   - `🟠 规格与计价偏差`：查表规则下的密封面/类型/壁厚错配、特材重量乘数低于企业规定系数、分材质废料扣减常数不符、10 档锻打费阶梯或特材附加费偏离、非 `304/316` 家族漏加 `+1元/kg` 固溶费、外径 `≥1800mm` 漏乘 `×1.05`、八字盲板分段加工费/利润倍数偏离、孔板法兰 `WNO` 漏加 `+500` 钻孔费、承诺交期短于整单总吨位标准交期、双相钢低温冲击漏列 `+2500` 及专项试验漏列按炉试样费、整单 `<1000元` 漏加 `+50` 木箱费、漏报空白行；
   - `🟡 商务条款与优化建议`：普通碳钢/铬钼钢提醒常规标 `不报`、单件 `≥100kg` 钢锭单价调整提示、`DN≤25` 小件加工费提示、`1.4404 / 316Ti / C207` 特殊牌号计价与技术偏离提示、底部商务三要素完备性。
3. **简洁回复结构**：
   - 按 `一、报价表审核总览 -> 二、分级疑点与建议修改方案（位置 | 原表当前值 | 参考核算值 | 疑点原因 | 建议修改方案） -> 三、审核产出文件（file:/// 可点击链接） -> 请您自行判断是否修改` 整理输出，不需要补充额外的分析或把握度点评。

---

## 三、材料基准单价查询与更新（Antigravity / CLI 命令行参考）

在 DeepSeek Harness 中直接调用 `quotation_sync_material_prices`；在终端环境中可调用 `scripts/qa_price_sync.py`（与智能报价生成技能共享 `%USERPROFILE%\.quotation_skill\local_material_prices.json`）：

```bash
# 查看当前生效的全材质含税基价、废料价、锻造加价、密度与数据来源
python -B "<本技能目录>/scripts/qa_price_sync.py" --status

# 手动更新指定材质单价、废料价与汇率
python -B "<本技能目录>/scripts/qa_price_sync.py" \
  --set "304L=14.8,316L=27.6,2205=25.2,N06625=190" \
  --set-scrap "304L=9.2,316L=18.2" \
  --set-rate "USD=7.18,EUR=7.80"

# 从本地材价表（.xlsx / .xls / .csv / .json）批量导入
python -B "<本技能目录>/scripts/qa_price_sync.py" --import-file "<当日材料价格表.xlsx>"

# 从远端 HTTPS URL 同步最新材价（可选 --persist-remote-url 保存默认远端源）
python -B "<本技能目录>/scripts/qa_price_sync.py" --sync-remote "<HTTPS_URL>" --persist-remote-url

# 恢复内置标准基准材价
python -B "<本技能目录>/scripts/qa_price_sync.py" --reset
```

如需单独查看复杂多 Sheet 报价表的版式分区与底层公式概览：
```bash
python -B "<本技能目录>/scripts/qa_intake.py" --path "<报价表路径>" --compact
```

如需进行历史成交 RMB/kg 分位基准库构建与报价异常偏离对标（v1.5.0 新增）：
```bash
python -B "<本技能目录>/scripts/qa_price_benchmark.py" --help
```
