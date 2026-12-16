export const MEMBERSHIP_TIERS = [
  { id: 'bronze', name: 'Bronze', memberType: 'Basic Member', discountPercent: 5, icon: '🥉' },
  { id: 'silver', name: 'Silver', memberType: 'Standard Member', discountPercent: 10, icon: '🥈' },
  { id: 'gold', name: 'Gold', memberType: 'Premium Member', discountPercent: 15, icon: '🥇' },
  { id: 'diamond', name: 'Diamond', memberType: 'VIP Member', discountPercent: 20, icon: '💎' }
];

export function membershipTier(value) {
  return MEMBERSHIP_TIERS.find((tier) => tier.id === value) || null;
}

export function membershipDiscount(subtotalCents, tier) {
  const assignedTier = membershipTier(tier);
  return assignedTier ? Math.round(subtotalCents * assignedTier.discountPercent / 100) : 0;
}