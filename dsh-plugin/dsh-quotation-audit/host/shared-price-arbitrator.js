/**
 * Dynamic Single-Instance Primary/Standby Arbitrator for `quotation_sync_material_prices`.
 *
 * Shared cross-plugin registry protocol (`Symbol.for('mtsco.dsh.sharedMaterialPriceTool.v1')`):
 *   - Both `dsh-quotation-audit` and `dsh-quotation-generator` share `%USERPROFILE%\.quotation_skill\local_material_prices.json`
 *     and expose the unified `quotation_sync_material_prices` tool schema.
 *   - Whichever plugin loads first registers `quotation_sync_material_prices` and claims `ownerId`.
 *   - When the second plugin loads, it records its factory in `providers` and skips duplicate tool registration.
 *   - If the active `ownerId` plugin unloads/disposes while a standby partner remains in `providers`,
 *     the standby partner's factory is invoked immediately to take over seamlessly with zero downtime.
 */

export const SHARED_PRICE_TOOL_SYMBOL = Symbol.for('mtsco.dsh.sharedMaterialPriceTool.v1');

export function getSharedPriceToolRegistry() {
  let reg = globalThis[SHARED_PRICE_TOOL_SYMBOL];
  if (!reg || typeof reg !== 'object') {
    reg = {
      ownerId: null,
      disposeTool: null,
      providers: new Map(),
    };
    globalThis[SHARED_PRICE_TOOL_SYMBOL] = reg;
  } else if (!(reg.providers instanceof Map)) {
    reg.providers = new Map();
  }
  return reg;
}

/**
 * Participate in the primary/standby single-instance registration for `quotation_sync_material_prices`.
 *
 * @param {string} pluginId - Unique plugin identifier (e.g. `'dsh-quotation-audit'`)
 * @param {() => (() => void) | void} registerFn - Factory calling `ctx.tools.register(toolDef)` and returning its disposer
 * @returns {() => void} Cleanup callback to run when this plugin disposes
 */
export function mountSharedMaterialPriceTool(pluginId, registerFn) {
  const reg = getSharedPriceToolRegistry();
  reg.providers.set(pluginId, registerFn);

  if (reg.ownerId === pluginId && typeof reg.disposeTool === 'function') {
    try { reg.disposeTool(); } catch { /* ignore stale reload */ }
    reg.ownerId = null;
    reg.disposeTool = null;
  }

  let myDisposer = null;
  if (!reg.ownerId) {
    const disposer = registerFn();
    myDisposer = typeof disposer === 'function' ? disposer : null;
    reg.ownerId = pluginId;
    reg.disposeTool = myDisposer;
  }

  return () => {
    const currentReg = getSharedPriceToolRegistry();
    if (currentReg.providers.get(pluginId) === registerFn) {
      currentReg.providers.delete(pluginId);
    }

    if (currentReg.ownerId === pluginId && (!myDisposer || currentReg.disposeTool === myDisposer)) {
      const prevDispose = currentReg.disposeTool;
      currentReg.ownerId = null;
      currentReg.disposeTool = null;
      if (typeof prevDispose === 'function') {
        try {
          prevDispose();
        } catch {
          // Ignore disposal error from host registry
        }
      }

      if (currentReg.providers.size > 0) {
        for (const [partnerId, partnerRegisterFn] of currentReg.providers.entries()) {
          try {
            const nextDisposer = partnerRegisterFn();
            currentReg.ownerId = partnerId;
            currentReg.disposeTool = typeof nextDisposer === 'function' ? nextDisposer : null;
            break;
          } catch {
            // If partner threw during failover, continue trying remaining providers
          }
        }
      }
    }
  };
}
