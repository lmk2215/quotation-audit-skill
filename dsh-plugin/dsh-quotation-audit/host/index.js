import { buildQuotationAuditSheetTool, buildSharedMaterialPriceSyncTool } from './audit-tools.js';
import { registerBundledAuditSkill } from './bundled-skill-provider.js';
import { mountSharedMaterialPriceTool } from './shared-price-arbitrator.js';

export const name = 'dsh-quotation-audit';
export const inject = ['tools'];

const ROUTING_SECTION_NAME = 'dsh-quotation-audit:routing-contract';
const ROUTING_SECTION_ORDER = 9515;

const ROUTING_CONTRACT_TEXT = [
  '## 工业报价表 12 维智能审核宿主契约 (dsh-quotation-audit)',
  '- 本环境已挂载进程内特权原生工具 `quotation_audit_sheet` 与 `quotation_sync_material_prices`（内置 26,360 条标准产品基准库与后台自动云端热更新）。请直接调用宿主原生工具，**无需**在受限沙盒终端运行 `find-plugins.py`、`inventory.py`、`kb.py` 或 `qa_update.py`/`qg_update.py`！',
  '- **多技能清晰分流（严禁越界误调）**：',
  '  1. 员工发来**已填写单价或公式的报价表**要求审核、查错漏、核对规格/特材密度/成本税点 -> 直接调用 **`quotation_audit_sheet`**（严格只审不改，单次调用即返回分级疑点、建议方案与只读高亮批注副本供员工自行判断；**切勿**调用 `blacklake_*` 或重新生成新报价单）；',
  '  2. 员工发来**客户询价单或需求文本**要求算价、生成正式报价单或索要缺失规格 -> 若已安装智能报价工具则调用 **`quotation_create_offer`**（**切勿**调用 `blacklake_*`）；',
  '  3. 查看或更新本地/表格/远端当期材料价格 -> 直接调用 **`quotation_sync_material_prices`**；',
  '  4. 已签章销售/购销合同建黑湖物料编码或录入销售订单 -> 交由 `blacklake_*` 工具处理，互不干扰。',
].join('\n');

export function apply(ctx, rawConfig = {}) {
  const config = {
    injectRoutingContract: true,
    autoUpdateCheck: true,
    autoLiftLowReasoning: true,
    ...rawConfig,
  };

  // 1. Register exclusive core tool: `quotation_audit_sheet`
  const auditToolDef = buildQuotationAuditSheetTool(config);
  ctx.effect(() => {
    const disposeAudit = ctx.tools.register(auditToolDef);
    return () => {
      if (typeof disposeAudit === 'function') {
        disposeAudit();
      }
    };
  });

  // 2. Register shared material price tool via primary/standby single-instance arbitrator
  const priceToolDef = buildSharedMaterialPriceSyncTool(config);
  ctx.effect(() => mountSharedMaterialPriceTool(name, () => ctx.tools.register(priceToolDef)));

  // 3. Register bundled `quotation-audit` skill provider
  ctx.inject(['skills'], (skCtx) => {
    skCtx.effect(() => registerBundledAuditSkill(skCtx));
  });

  // 4. Inject concise static 3-skill routing contract (no global hooks, no port listeners)
  if (config.injectRoutingContract !== false) {
    ctx.inject(['systemPrompt'], (spCtx) => {
      spCtx.effect(() =>
        spCtx.systemPrompt.section({
          name: ROUTING_SECTION_NAME,
          order: ROUTING_SECTION_ORDER,
          interpolate: false,
          text: ROUTING_CONTRACT_TEXT,
        }),
      );
    });
  }
}

export default {
  name,
  inject,
  apply,
};
