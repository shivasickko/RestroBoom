/**
 * Authoritative Server-Side Pricing & Tax Calculator
 * All calculations happen in INTEGER MINOR UNITS (paise / cents) to eliminate IEEE-754 float errors.
 * Clients NEVER supply unit prices, taxes, or totals.
 */

export interface ModifierOption {
  id: string;
  name: string;
  priceMinor: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  required?: boolean;
  multi?: boolean;
  options: ModifierOption[];
}

export interface AuthoritativeMenuItem {
  id: string;
  name: string;
  priceMinor: number;
  available: boolean;
  modifiers: ModifierGroup[];
}

export interface OrderLineRequest {
  menuItemId: string;
  quantity: number;
  modifierOptionIds?: string[];
  notes?: string;
}

export interface CalculatedOrderLine {
  menuItemId: string;
  name: string;
  unitPriceMinor: number;
  modifierPriceMinor: number;
  quantity: number;
  selectedModifiers: Array<{ groupName: string; optionId: string; name: string; priceMinor: number }>;
  lineTotalMinor: number;
  notes: string;
}

export interface CalculatedOrder {
  lines: CalculatedOrderLine[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  totalMinor: number;
}

export function calculateAuthoritativeOrder(params: {
  requests: OrderLineRequest[];
  menuMap: Map<string, AuthoritativeMenuItem>;
  taxRateBps: number;
  serviceChargeBps?: number;
  discountMinorRequested?: number;
  allowUnavailable?: boolean;
}): CalculatedOrder {
  const {
    requests,
    menuMap,
    taxRateBps,
    serviceChargeBps = 0,
    discountMinorRequested = 0,
    allowUnavailable = false,
  } = params;

  if (!requests.length) {
    throw new Error('Order must contain at least one item.');
  }

  const lines: CalculatedOrderLine[] = [];
  let subtotalMinor = 0;

  for (const req of requests) {
    const qty = Math.floor(Number(req.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
      throw new Error('Quantity must be an integer between 1 and 50.');
    }

    const item = menuMap.get(req.menuItemId);
    if (!item) {
      throw new Error(`Invalid menu item referenced in order.`);
    }
    if (!allowUnavailable && !item.available) {
      throw new Error(`"${item.name}" is currently sold out.`);
    }

    const requestedMods = new Set(req.modifierOptionIds || []);
    const selectedModifiers: CalculatedOrderLine['selectedModifiers'] = [];
    let modifierPriceMinor = 0;

    for (const group of item.modifiers) {
      let chosenInGroup = 0;
      for (const opt of group.options) {
        if (requestedMods.has(opt.id)) {
          if (!group.multi && chosenInGroup >= 1) {
            throw new Error(`Only one option allowed for "${group.name}".`);
          }
          chosenInGroup++;
          modifierPriceMinor += Math.max(0, Math.round(opt.priceMinor));
          selectedModifiers.push({
            groupName: group.name,
            optionId: opt.id,
            name: opt.name,
            priceMinor: Math.max(0, Math.round(opt.priceMinor)),
          });
        }
      }
      if (group.required && chosenInGroup === 0 && group.options.length > 0) {
        throw new Error(`Please select an option for "${group.name}" on "${item.name}".`);
      }
    }

    const unitPriceMinor = Math.max(0, Math.round(item.priceMinor));
    const lineTotalMinor = (unitPriceMinor + modifierPriceMinor) * qty;
    subtotalMinor += lineTotalMinor;

    lines.push({
      menuItemId: item.id,
      name: item.name,
      unitPriceMinor,
      modifierPriceMinor,
      quantity: qty,
      selectedModifiers,
      lineTotalMinor,
      notes: (req.notes || '').slice(0, 200),
    });
  }

  // Clamp discount strictly between 0 and subtotalMinor
  const discountMinor = Math.max(0, Math.min(Math.round(discountMinorRequested), subtotalMinor));
  const taxableMinor = Math.max(0, subtotalMinor - discountMinor);

  // Basis points math: 500 bps = 5.00%
  const serviceChargeMinor = Math.round((taxableMinor * Math.max(0, serviceChargeBps)) / 10_000);
  const taxMinor = Math.round(((taxableMinor + serviceChargeMinor) * Math.max(0, taxRateBps)) / 10_000);
  const totalMinor = taxableMinor + serviceChargeMinor + taxMinor;

  return {
    lines,
    subtotalMinor,
    discountMinor,
    taxMinor,
    serviceChargeMinor,
    totalMinor,
  };
}
