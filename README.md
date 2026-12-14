# 智能报价表多维审核与疑点诊断技能包（闭源二进制发行版 v1.1+）

> **🔒 闭源专有软件声明（Proprietary Binary Distribution — All Rights Reserved）**：
> 本仓库仅提供经过原生机器码编译与 AES-256-GCM 加密封装的**闭源可执行组件**（`bin/qa_cli.exe` + `bin/qa_bundle.dat` 及 DeepSeek Harness 原生宿主插件 `dsh-quotation-audit`），供公司内部授权员工及其 AI 智能体拉取安装与对话前自动热更新。本项目**非开源项目**，不包含明文源码，保留全部著作权与商业秘密权利（详见 [LICENSE](./LICENSE)）。

---

## ✨ 核心功能亮点

1. **严格「只审不改」工作模式**：
   - 员工将自己填写好的报价表拖入对话框，技能自动完成深度体检，**绝不强行覆写或破坏员工原表**（内置原表 SHA-256 零修改校验）；
   - 分级输出 `🔴 高危必查疑点`、`🟠 规格与计价偏差`、`🟡 商务条款与优化建议`，逐条给出**位置、原表当前值、参考核算值、疑点原因与建议修改方案**，并附带一份带悬停气泡与高亮底色的 `<原表名>_审核疑点批注.xlsx` 副本，由员工自行判断！
2. **DeepSeek Harness (`dsh`) 原生宿主插件特权直连（v1.1+ 重磅升级）**：
   - 针对 `dsh` 默认 `workspace-write` / `sandbox-local` 终端沙盒环境专门提供原生宿主插件 **`dsh-quotation-audit`**（自包含 `runtime/bin/` 闭源引擎与 `.tgz` 免脚本安装包）；
   - 注册进程内原生工具 **`quotation_audit_sheet`**（单次调用即完整返回 `audit_report.md` 全文、SHA-256 零篡改回执与高亮批注副本路径，彻底免除终端沙盒拦截）与 **`quotation_sync_material_prices`**（支持与『智能报价生成插件』动态单实例主备协同去重，与黑湖销售插件三技能任意组合零冲突共存！）。
3. **12 维工业级深度审核引擎（内嵌 26,360 条标准产品基准库）**：
   - **公式与汇总防呆**：检出 `#REF!/#DIV/0!/#VALUE!/#NAME?/#NUM!`、正式报价列 `#N/A`、拖拽串行错位引用、`单价×数量≠合价`、`SUM/SUBTOTAL` 汇总漏行与错列；
   - **左右双区规格错配识别**：自动比对左侧客户询价原文与右侧查表/手算参数（材质降级如 `316L->304L`、密封面 `FF/RTJ/ENF->RF`、壁厚 `SCH80S/XS->STD`、压力 `300#->150#`、短半径弯头 `SR->LR`、无缝 `SMLS` vs 焊制 `WELD`、`≥26"` 大法兰 `B16.47A/B` 系列混淆及大口径 `SO` `BS 3293` 标注核查）；
   - **特材物理密度漏修正捕手**：精准追踪镍基（`C276` 8.89、`625` 8.44、`400` 8.80、`825` 8.14）、白铜（`C70600` 8.94）、双相钢（`2205/2507` 7.80）、钛材（`TA2` 4.51）的手算公式链，检出沿用不锈钢 `0.00623/0.02491` 常数却漏乘密度比 `rho/7.93` 的隐蔽亏本点；
   - **成本、税点与单位陷阱拦截**：检出成本倒挂、忘记 `/0.87` 开票税点、手敲少打零笔误、同表尺寸/压力/壁厚单调性倒挂、相同规格重复行单价不一、钢管 `FT(英尺)` vs `M(米)` vs `6m/支` 与孔板法兰 `SET(套)` 单位错配、车削余量 `<4mm`、孔板法兰 `WNO` 漏加 `+500` 钻孔费、漏报空白行、普通碳钢 `不报` 提醒及底部商务三要素/按炉号试样费完备性。
4. **当期材料价格动态同步 & 云端无感热更新**：
   - 支持员工口头输入、导入本地 `.xlsx/.xls/.csv/.json` 材价表或连接远端 URL 动态更新材价（与『智能报价生成技能』无缝共享 `%USERPROFILE%\.quotation_skill\local_material_prices.json`）；
   - 自动检查云端新版本并无损热更新，绝不覆盖员工本地自定义材价。

---

## 🚀 一键安装指南

### 方式一：DeepSeek Harness (`dsh`) 桌面端员工安装（推荐原生插件）

1. **脚本一键挂载（自动配置 `desktop` 与 `acp` 双环境，不误伤既有黑湖/报价插件）**：
   解压 `报价审核skills_最终分发包.zip` 后，在 PowerShell 中执行：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\dsh-plugin\dsh-quotation-audit\scripts\install-dsh-plugin.ps1
   ```
2. **或直接在 DSH「插件市场」离线导入单文件包**：
   直接在 DeepSeek Harness 插件管理界面导入 `dsh-plugin/dsh-quotation-audit-1.1.0.tgz`（包内已自包含 `runtime/bin/qa_cli.exe` 与 `qa_bundle.dat`，即装即用！）。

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
│   ├── dsh-quotation-audit-1.1.0.tgz               # DSH 插件市场单文件自包含离线安装包
│   └── dsh-quotation-audit/                        # DeepSeek Harness 原生宿主插件目录
│       ├── package.json
│       ├── dsh.plugin.json
│       ├── cordis.patch.yml
│       ├── host/                                   # 原创模块化 ESM 宿主桥接与共享材价仲裁器
│       ├── skills/quotation-audit/SKILL.md         # 内置 Bundled 技能说明
│       ├── runtime/bin/                            # 自包含闭源二进制引擎 (qa_cli.exe + qa_bundle.dat)
│       └── scripts/install-dsh-plugin.ps1          # 跨设备幂等挂载脚本
└── quotation-audit/                                # 通用技能主体目录（Antigravity / Windows CLI）
    ├── SKILL.md                                    # 智能体标准调用工作流说明
    ├── VERSION.json                                # 同步版本清单
    ├── bin/
    │   ├── qa_cli.exe                              # 原生编译闭源执行引擎 (Windows x64)
    │   └── qa_bundle.dat                           # AES-256-GCM 加密核心与内嵌 26,360 条知识库
    └── scripts/
        ├── qa_update.py                            # 对话前云端版本检查与自动热更新入口
        ├── qa_price_sync.py                        # 本地/远端当期材料单价同步管理入口
        ├── qa_intake.py                            # 多格式报价表无损解析入口
        └── qa_audit.py                             # 12 维深度报价审核与批注副本生成入口
```

> **运行环境要求**：Windows x64，已安装 Python 3（建议安装表格与 PDF 解析依赖：`pip install openpyxl xlrd pdfplumber pymupdf`）。
