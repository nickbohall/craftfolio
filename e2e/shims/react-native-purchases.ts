// @ts-nocheck
// A pretend store. Tests steer it through window.__store:
// { outcome: 'success'|'cancel'|'error'|'pending'|'unentitled', offline, noOffering, loginFails, restoreDelay }.
// window.__storeUpdate() tells the app its customer info changed, as the real SDK does.
let userId = null;
const listeners = new Set();
const store = () => window.__store ?? {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const PURCHASES_ERROR_CODE = { PURCHASE_CANCELLED_ERROR: '1', PAYMENT_PENDING_ERROR: '20', PRODUCT_ALREADY_PURCHASED_ERROR: '6' };
async function info(id = userId) {
  if (!id) throw new Error('Purchases has not been configured');
  if (store().offline) throw new Error('Error performing request.');
  const { active } = await fetch(`/test/entitled?userId=${id}`).then((r) => r.json());
  return { originalAppUserId: id, entitlements: { active: active ? { premium: {} } : {} } };
}
window.__storeUpdate = async () => { const i = await info(); listeners.forEach((l) => l(i)); };
window.__storeUser = () => userId;
const product = { identifier: 'premium_lifetime', price: 14.99, priceString: '$14.99', title: 'Craftfolio Pro' };
const pkg = { identifier: '$rc_lifetime', product };
export default {
  configure: ({ appUserID }) => { userId = appUserID; },
  // As in the real SDK, a failed log-in leaves the previous customer in place.
  logIn: async (id) => {
    if (store().loginFails) throw new Error('Error performing request.');
    const customerInfo = await info(id);
    userId = id;
    return { customerInfo, created: false };
  },
  logOut: async () => { userId = 'anonymous'; return info(); },
  getAppUserID: async () => userId,
  getCustomerInfo: () => info(),
  invalidateCustomerInfoCache: async () => {},
  addCustomerInfoUpdateListener: (l) => { listeners.add(l); },
  removeCustomerInfoUpdateListener: (l) => listeners.delete(l),
  getOfferings: async () => {
    if (store().offline) throw new Error('Error performing request.');
    return { current: store().noOffering ? null : { identifier: 'default', lifetime: pkg, availablePackages: [pkg] } };
  },
  purchasePackage: async () => {
    const buyer = userId;
    const outcome = store().outcome ?? 'success';
    await wait(200);
    if (outcome === 'cancel') throw Object.assign(new Error('Purchase was cancelled.'), { userCancelled: true, code: '1' });
    if (outcome === 'error') throw Object.assign(new Error('There was a problem with the App Store.'), { code: '2' });
    if (outcome === 'pending') throw Object.assign(new Error('The payment is pending.'), { code: '20' });
    if (outcome === 'unentitled') return { customerInfo: await info(buyer) };
    await fetch('/test/purchase', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: buyer }) });
    return { customerInfo: await info(buyer) };
  },
  restorePurchases: async () => {
    const result = await info();
    await wait(store().restoreDelay ?? 0);
    return result;
  },
  syncPurchasesForResult: async () => ({ customerInfo: await info() }),
};
