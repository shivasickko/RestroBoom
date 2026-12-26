export type PlanId = 'starter' | 'pro' | 'ultimate';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyInr: number;
  annualInr: number; // ~16.7% off (2 months free)
  monthlyUsd: number;
  annualUsd: number;
  badge?: string;
  maxTables: number;
  features: string[];
  capabilities: {
    qrMenu: boolean;
    qrOrdering: boolean;
    pos: boolean;
    kds: boolean;
    analytics: boolean;
    advancedAnalytics: boolean;
    exportCsv: boolean;
    onlinePayments: boolean;
    multiBranch: boolean;
    customDomain: boolean;
    promos: boolean;
  };
}

export const ADDON_POS_ANALYTICS = {
  id: 'pos_analytics_addon',
  name: 'Lite POS + Unified Analytics Add-on',
  description: 'Add cashier billing, receipts, and real-time analytics on top of Starter.',
  monthlyInr: 399,
  annualInr: 3990,
  monthlyUsd: 14,
  annualUsd: 140,
};

export const PLAN_DEFINITIONS: Record<PlanId, PlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    tagline: 'Branded digital QR menu for cafes & quick setups',
    monthlyInr: 399,
    annualInr: 3990,
    monthlyUsd: 15,
    annualUsd: 150,
    maxTables: 15,
    features: [
      'Interactive mobile QR menu (0% commission)',
      'Instant sold-out toggle & price updates',
      'Dietary tags, allergens & dish photos',
      'Signed anti-spoof table QR codes (up to 15 tables)',
      'Optional Lite POS + Analytics add-on',
    ],
    capabilities: {
      qrMenu: true,
      qrOrdering: false,
      pos: false,
      kds: false,
      analytics: false,
      advancedAnalytics: false,
      exportCsv: false,
      onlinePayments: false,
      multiBranch: false,
      customDomain: false,
      promos: false,
    },
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Full QR ordering, Lite Web POS, KDS & real-time analytics',
    monthlyInr: 1199,
    annualInr: 11990,
    monthlyUsd: 39,
    annualUsd: 390,
    badge: 'Most Popular',
    maxTables: 50,
    features: [
      'Everything in Starter + unlimited items',
      'Table QR ordering with modifiers & live tracker',
      'Built-in Lite Web POS (PWA, offline-safe queue)',
      'Real-time Kitchen Display System (KDS)',
      'Unified QR + POS analytics & shift Z-report',
      'Staff PIN switching & tamper-proof audit logs',
      'Call waiter / Request bill alerts',
    ],
    capabilities: {
      qrMenu: true,
      qrOrdering: true,
      pos: true,
      kds: true,
      analytics: true,
      advancedAnalytics: false,
      exportCsv: false,
      onlinePayments: false,
      multiBranch: false,
      customDomain: false,
      promos: false,
    },
  },
  ultimate: {
    id: 'ultimate',
    name: 'Ultimate',
    tagline: 'For high-volume restaurants & multi-branch brands',
    monthlyInr: 2999,
    annualInr: 29990,
    monthlyUsd: 99,
    annualUsd: 990,
    badge: 'Best Value',
    maxTables: 200,
    features: [
      'Everything in Pro (up to 200 tables)',
      'Advanced peak-hour & menu-engineering analytics',
      'CSV / accounting-ready report exports',
      'Online payments readiness & promo codes',
      'Custom domain support (menu.yourbrand.com)',
      'Multi-branch control & priority support',
    ],
    capabilities: {
      qrMenu: true,
      qrOrdering: true,
      pos: true,
      kds: true,
      analytics: true,
      advancedAnalytics: true,
      exportCsv: true,
      onlinePayments: true,
      multiBranch: true,
      customDomain: true,
      promos: true,
    },
  },
};

export interface EffectiveCapabilities {
  qrMenu: boolean;
  qrOrdering: boolean;
  pos: boolean;
  kds: boolean;
  analytics: boolean;
  advancedAnalytics: boolean;
  exportCsv: boolean;
  onlinePayments: boolean;
  multiBranch: boolean;
  customDomain: boolean;
  promos: boolean;
}

export function getEffectiveCapabilities(plan: PlanId, posAnalyticsAddon: boolean): EffectiveCapabilities {
  const base = { ...PLAN_DEFINITIONS[plan].capabilities };
  if (plan === 'starter' && posAnalyticsAddon) {
    base.pos = true;
    base.analytics = true;
  }
  return base;
}

export function getPlanMonthlyMrrInr(plan: PlanId, posAnalyticsAddon: boolean, billingCycle: string): number {
  const def = PLAN_DEFINITIONS[plan];
  const base = billingCycle === 'annual' ? Math.round(def.annualInr / 12) : def.monthlyInr;
  const addon = plan === 'starter' && posAnalyticsAddon
    ? (billingCycle === 'annual' ? Math.round(ADDON_POS_ANALYTICS.annualInr / 12) : ADDON_POS_ANALYTICS.monthlyInr)
    : 0;
  return base + addon;
}
