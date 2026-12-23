// @ts-nocheck
// A pretend store. Tests steer it through window.__store: { outcome: 'success'|'cancel'|'error'|'pending', offline }.
let userId = null;
const store = () => window.__store ?? {};
export const PURCHASES_ERROR_CODE = { PAYMENT_PENDING_ERROR: '20', PRODUCT_ALREADY_PURCHASED_ERROR: '6' };
async function info() {
  if (!userId) throw new Error('Purchases has not been configured');
  if (store().offline) throw new Error('Error performing request.');
  const { active } = await fetch(`/test/entitled?userId=${userId}`).then((r) => r.json());
  return { originalAppUserId: userId, entitlements: { active: active ? { premium: {} } : {} } };
}
const product = { identifier: 'premium_lifetime', price: 14.99, priceString: '$14.99', title: 'Craftfolio Pro' };
const pkg = { identifier: '$rc_lifetime', product };
export default {
  configure: ({ appUserID }) => { userId = appUserID; },
  logIn: async (id) => { userId = id; return { customerInfo: await info(), created: false }; },
  logOut: async () => { userId = 'anonymous'; return info(); },
  getCustomerInfo: info,
  getOfferings: async () => {
    if (store().offline) throw new Error('Error performing request.');
    return { current: store().noOffering ? null : { identifier: 'default', lifetime: pkg, availablePackages: [pkg] } };
  },
  purchasePackage: async () => {
    const outcome = store().outcome ?? 'success';
    await new Promise((r) => setTimeout(r, 200));
    if (outcome === 'cancel') throw Object.assign(new Error('Purchase was cancelled.'), { userCancelled: true, code: '1' });
    if (outcome === 'error') throw Object.assign(new Error('There was a problem with the App Store.'), { code: '2' });
    if (outcome === 'pending') throw Object.assign(new Error('The payment is pending.'), { code: '20' });
    await fetch('/test/purchase', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId }) });
    return { customerInfo: await info() };
  },
  restorePurchases: info,
  syncPurchasesForResult: async () => ({ customerInfo: await info() }),
};
