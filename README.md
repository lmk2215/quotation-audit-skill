# 智能报价表多维审核与疑点诊断技能包（闭源二进制发行版 v1.3.1）

> **🔒 闭源专有软件声明（Proprietary Binary Distribution — All Rights Reserved）**：
> 本仓库仅提供经过原生机器码编译与 AES-256-GCM 加密封装的**闭源可执行组件**（`bin/qa_cli.exe` + `bin/qa_bundle.dat` 及 DeepSeek Harness 0.3+ 原生宿主插件 `dsh-quotation-audit`），供公司内部授权员工及其 AI 智能体拉取安装与自动热更新。本项目**非开源项目**，不包含明文源码，保留全部著作权与商业秘密权利（详见 [LICENSE](./LICENSE)）。

---

## ✨ 核心功能亮点

1. **「只审不改」零破坏审核模式**：
   - 员工将填写好的报价表拖入对话框，技能自动完成深度体检，不修改员工原表（内置原表 SHA-256 零篡改校验）；
   - 分级输出 `🔴 高危必查疑点`、`🟠 规格与计价偏差`、`🟡 商务条款与优化建议`，逐条给出**位置、原表当前值、参考核算值、疑点原因与建议修改方案**，并生成带悬停气泡与高亮底色的 `<原表名>_审核疑点批注.xlsx` 副本，由员工自行判断。
2. **DeepSeek Harness (`0.3.0+`) 原生插件极速直出与自动自愈（v1.3+ 全面升级）**：
   - 专为 `dsh 0.3.0+` 沙盒架构优化：移除冗余推理升档与提示词干扰，`quotation_audit_sheet` 单次调用直接返回精炼的审核总览表与分级疑点定稿，响应更快、思考开销显著降低；
   - **插件缺失无终端自动自愈**：若插件被第三方清理工具移除，技能支持在对话中通过 `plugin_manager` 自动从本地随附离线包 `quotation-audit/dsh/dsh-quotation-audit.tgz` 或远端稳定地址 `https://github.com/lmk2215/quotation-audit-skill/releases/latest/download/dsh-quotation-audit.tgz` 恢复安装；
   - **共享材价工具主备协同**：`quotation_sync_material_prices` 支持与『智能报价生成插件』动态单实例主备协同去重，与黑湖销售插件三技能任意组合零冲突共存。
3. **12 维工业级深度审核引擎（内嵌 26,069 条标准产品基准库）**：
   - **公式与汇总防呆**：检出 `#REF!/#DIV/0!/#VALUE!/#NAME?/#NUM!`、正式报价列 `#N/A`、拖拽串行错位引用、`单价×数量≠合价`、`SUM/SUBTOTAL` 汇总漏行与错列；
   - **左右双区规格错配识别**：自动比对左侧客户询价原文与右侧查表/手算参数（材质、密封面、类型、壁厚、压力、弯头半径、无缝/焊制、`≥26"` 大法兰 `B16.47A/B` 系列混淆及大口径 `SO` `BS 3293` 标注）；
   - **特材重量系数与阶梯计价核查**：覆盖双相钢、超级奥氏体、镍基合金、白铜、钛材重量系数、分材质废料扣减常数、10 档锻打费阶梯、固溶费、外径 `≥1800mm` 系数、八字盲板分段计价与孔板法兰钻孔费；
   - **成本、税点与商务防漏**：检出成本倒挂、漏除 `0.87` 开票税点、少打零笔误、同表尺寸/压力/壁厚单调性倒挂、`FT/M/6m/SET` 计价单位陷阱、漏报空白行、整单吨位交期与专项试验试样费缺漏。
4. **当期材料价格动态同步 & 云端热更新**：
   - 支持手动输入、导入本地 `.xlsx/.xls/.csv/.json` 材价表或连接远端 URL 动态更新材价（与『智能报价生成技能』共享 `%USERPROFILE%\.quotation_skill\local_material_prices.json`）；
   - 云端热更新不覆盖员工本地自定义材价，且支持自动检测并修复本机 DSH 插件挂载（输出 `[DSH_PLUGIN_REPAIRED]`）。

---

## 🚀 一键安装与装机管家恢复指南

### 方式一：DeepSeek Harness (`dsh 0.3.0+`) 桌面端安装（推荐原生插件）

1. **脚本一键挂载 / 修复（自动配置 `desktop` 与 `acp` 双环境，不误伤其他已装插件）**：
   解压 `报价审核skills_最终分发包.zip` 后，在 PowerShell 中执行：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\dsh-plugin\dsh-quotation-audit\scripts\install-dsh-plugin.ps1
   ```
2. **或在 DSH「插件管理」导入单文件 `.tgz` 包**：
   直接导入无版本号稳定包 `dsh-plugin/dsh-quotation-audit.tgz`（或带版本号包 `dsh-plugin/dsh-quotation-audit-1.3.1.tgz`），包内已自包含 `runtime/bin/qa_cli.exe` 与 `qa_bundle.dat`。

> **⚠️ 关于「装机管家 (`dsh-starter-suite`)」深度净化的注意事项**：
> 第三方插件「装机管家」的「深度净化 (`reset-to-curated`)」功能会将非官方白名单插件从 `desktop` 配置中移除。若执行深度净化后发现 `quotation_audit_sheet` 原生工具消失，可通过以下任一方式快速恢复：
> 1. **对话内自动恢复**：直接在 DSH 对话中发送报价表请求审核，智能体会自动调用 `plugin_manager` 从本地随附包或远端稳定地址恢复插件；
> 2. **一键修复脚本**：运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\dsh-plugin\dsh-quotation-audit\scripts\install-dsh-plugin.ps1 -Repair`；
> 3. **外部热更新自愈**：在 Antigravity 或命令行运行 `python -B "<技能目录>/scripts/qa_update.py" --check-and-update`，会自动检测并修复本机 DSH 挂载。

### 方式二：Google Antigravity / 通用 Agent 口令一键安装

直接将以下安装口令复制发送给您的 AI 智能体：

```text
请从 https://github.com/lmk2215/quotation-audit-skill 下载并安装「报价审核技能包」：将仓库中的 quotation-audit 文件夹部署到 %USERPROFILE%\.gemini\config\skills\quotation-audit（若本机装有 DeepSeek Harness，同时运行 dsh-plugin/dsh-quotation-audit/scripts/install-dsh-plugin.ps1 完成原生插件挂载），最后运行 python -B "<技能目录>/scripts/qa_update.py" --check-and-update 验证版本。
```

---

## 📁 发行包目录结构

```text
报价审核skills/
├── LICENSE                                         # 闭源专有版权声明 (All Rights Reserved)
├── VERSION.json                                    # 云端版本清单与更新日志
├── README.md                                       # 安装与使用手册
├── 报价审核skills_最终分发包.zip                    # 员工一键下载离线分发压缩包
├── dsh-plugin/
│   ├── dsh-quotation-audit.tgz                     # 无版本号稳定别名包（供 releases/latest/download 与自动自愈拉取）
│   ├── dsh-quotation-audit-1.3.1.tgz         # 带版本号归档离线安装包
│   └── dsh-quotation-audit/                        # DeepSeek Harness 0.3+ 原生宿主插件目录
│       ├── package.json
│       ├── dsh.plugin.json
│       ├── cordis.patch.yml
│       ├── host/                                   # 模块化 ESM 宿主桥接、精炼结果组装与共享材价仲裁器
│       ├── skills/quotation-audit/SKILL.md         # 内置 Bundled 技能说明（含 plugin_manager 自愈指引）
│       ├── runtime/bin/                            # 自包含闭源二进制引擎 (qa_cli.exe + qa_bundle.dat)
│       └── scripts/install-dsh-plugin.ps1          # 跨设备幂等挂载与 -Repair 修复脚本
└── quotation-audit/                                # 通用技能主体目录（Antigravity / DSH 独立技能 / Windows CLI）
    ├── SKILL.md                                    # 智能体标准调用与插件自愈说明
    ├── VERSION.json                                # 同步版本清单
    ├── dsh/
    │   └── dsh-quotation-audit.tgz                 # 随技能附带的本地离线自愈插件包
    ├── bin/
    │   ├── qa_cli.exe                              # 原生编译闭源执行引擎 (Windows x64)
    │   └── qa_bundle.dat                           # AES-256-GCM 加密核心与内嵌 26,069 条知识库
    └── scripts/
        ├── qa_update.py                            # 云端版本检查、热更新与 DSH 挂载自动修复入口
        ├── qa_price_sync.py                        # 本地/远端当期材料单价同步管理入口
        ├── qa_intake.py                            # 多格式报价表无损解析入口
        └── qa_audit.py                             # 12 维深度报价审核与批注副本生成入口
```

> **运行环境要求**：Windows x64，已安装 Python 3（建议安装表格与 PDF 解析依赖：`pip install openpyxl xlrd pdfplumber pymupdf`）。
