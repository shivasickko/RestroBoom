export type PlanId = 'starter' | 'pro' | 'ultimate';
export type UserRole = 'super_admin' | 'owner' | 'manager' | 'cashier' | 'kitchen';

export interface Capabilities {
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

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyInr: number;
  annualInr: number;
  monthlyUsd: number;
  annualUsd: number;
  badge?: string;
  maxTables: number;
  features: string[];
  capabilities: Capabilities;
}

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

export interface MenuCategory {
  id: string;
  name: string;
  sort_order: number;
  active?: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  priceMinor: number;
  imageUrl: string;
  isVeg: boolean;
  isBestseller: boolean;
  allergens: string;
  prepMinutes: number;
  modifiers: ModifierGroup[];
  available: boolean;
}

export interface RestaurantProfile {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  cuisine: string;
  address: string;
  phone: string;
  gstNumber: string;
  accentColor: string;
  currency: string;
  taxRateBps: number;
  serviceChargeBps: number;
  plan: PlanId;
  posAnalyticsAddon: boolean;
  billingCycle: 'monthly' | 'annual';
  status: string;
  maxTables: number;
  customDomain: string;
  openingHours: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  restaurantId: string | null;
  mfaEnabled: boolean;
}

export interface AuthState {
  user: UserProfile;
  activeStaff: UserProfile;
  impersonatedBy: string | null;
  restaurant: RestaurantProfile | null;
  capabilities: Capabilities | null;
}

export interface OrderItem {
  id?: string;
  menuItemId?: string;
  name: string;
  unitPriceMinor?: number;
  modifierPriceMinor?: number;
  quantity: number;
  modifiers: Array<{ groupName?: string; name: string; priceMinor: number }>;
  lineTotalMinor: number;
  notes?: string;
}

export interface OrderRecord {
  id: string;
  invoiceNumber: string;
  tableId?: string | null;
  tableLabel: string;
  channel: 'qr' | 'pos' | 'takeaway';
  status: 'received' | 'preparing' | 'ready' | 'served' | 'voided';
  paymentStatus: 'unpaid' | 'paid' | 'refunded';
  paymentMethod: string;
  subtotalMinor: number;
  discountMinor: number;
  discountReason?: string;
  taxMinor: number;
  serviceChargeMinor: number;
  totalMinor: number;
  customerName?: string;
  notes?: string;
  createdAt: string;
  items: OrderItem[];
}
