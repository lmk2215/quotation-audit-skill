import { buildQuotationAuditSheetTool, buildSharedMaterialPriceSyncTool } from './audit-tools.js';
import { registerBundledAuditSkill } from './bundled-skill-provider.js';
import { mountSharedMaterialPriceTool } from './shared-price-arbitrator.js';

export const name = 'dsh-quotation-audit';
export const inject = ['tools'];

const ROUTING_SECTION_NAME = 'dsh-quotation-audit:routing-contract';
const ROUTING_SECTION_ORDER = 9515;

// Concise <=7-line calm routing contract (no all-caps directives, no reasoning lift, zero terminal detours)
const ROUTING_CONTRACT_TEXT = [
  '报价审核工具路由说明：',
  '- 审核员工已填单价或公式的报价表：直接调用 `quotation_audit_sheet`（引擎已在后台完成 12 维核算与版本检查，无需先加载 skill、无需调用终端、也无需再读文件逐格复核）。',
  '- 根据客户询价单或需求文本算价出正式报价单：使用 `quotation_create_offer`（按需参考 `quotation-generator` 技能）。',
  '- 查询或更新当期材料价格、废料价与汇率：直接调用 `quotation_sync_material_prices`。',
  '- 已签章销售合同建黑湖编码或录单：交给 `blacklake_*` 工具。',
  '- 回复用户时直接按工具返回的表格与结论整理，不需要补充额外的分析、把握度或复核建议。',
].join('\n');

export function apply(ctx, rawConfig = {}) {
  const config = {
    injectRoutingContract: true,
    autoUpdateCheck: true,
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

  // 4. Inject concise static routing contract (6 lines, no global hooks, no port listeners)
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
