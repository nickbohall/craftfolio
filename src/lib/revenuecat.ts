import { Platform } from 'react-native';
import Purchases, { PURCHASES_ERROR_CODE, type CustomerInfo } from 'react-native-purchases';

const API_KEY = Platform.OS === 'ios'
  ? (process.env.EXPO_PUBLIC_REVENUECAT_API_KEY_IOS ?? '')
  : (process.env.EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID ?? '');
const ENTITLEMENT_ID = 'premium';
const IDENTITY_TIMEOUT = 15_000;

/**
 * success: Pro is active. cancelled: they backed out. unavailable: the store has nothing to sell us.
 * pending: waiting for approval or payment. unlocking: paid, but Pro isn't active yet. none: nothing to restore.
 */
export type PurchaseOutcome = 'success' | 'cancelled' | 'unavailable' | 'pending' | 'unlocking' | 'none';

/** The store isn't signed in as the person using the app, so buying now could credit someone else. */
export class StoreUserError extends Error {}

let sdkConfigured = false;

// Logging in and out of the store happens strictly one at a time, in the order it was asked for.
let identityQueue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = identityQueue.then(() => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The store took too long to answer.')), IDENTITY_TIMEOUT);
    job().then(resolve, reject).finally(() => clearTimeout(timer));
  }));
  identityQueue = run.catch(() => {});
  return run;
}

const isPro = (info: CustomerInfo) => info.entitlements.active[ENTITLEMENT_ID] !== undefined;
const isErrorCode = (e: any, code: PURCHASES_ERROR_CODE) => e?.code === code || e?.userInfo?.code === code;

/** Makes the store's customer the given user, or throws StoreUserError. */
async function identify(userId: string): Promise<CustomerInfo> {
  try {
    return await inTurn(async () => {
      if (!sdkConfigured) {
        Purchases.configure({ apiKey: API_KEY, appUserID: userId });
        sdkConfigured = true;
      }
      const { customerInfo } = await Purchases.logIn(userId);
      if ((await Purchases.getAppUserID()) !== userId) throw new Error('Store user mismatch');
      return customerInfo;
    });
  } catch (e: any) {
    throw new StoreUserError(e?.message);
  }
}

export async function logOutPurchases(): Promise<void> {
  if (!sdkConfigured) return;
  // Throws if the store user is already anonymous, which is what we want anyway.
  await inTurn(() => Purchases.logOut()).catch(() => {});
}

/** The store's own localized price, e.g. "$14.99" or "14,99 €". Null if the store can't be reached. */
export async function getPremiumPrice(): Promise<string | null> {
  try {
    const { current } = await Purchases.getOfferings();
    return (current?.lifetime ?? current?.availablePackages[0])?.product.priceString ?? null;
  } catch {
    return null;
  }
}

async function afterPending(): Promise<PurchaseOutcome> {
  await Purchases.syncPurchasesForResult().catch(() => {});
  const info = await Purchases.getCustomerInfo().catch(() => null);
  return info && isPro(info) ? 'success' : 'pending';
}

export async function purchasePremium(userId: string): Promise<PurchaseOutcome> {
  await identify(userId);
  const { current } = await Purchases.getOfferings();
  const pkg = current?.lifetime ?? current?.availablePackages[0];
  if (!pkg) return 'unavailable';
  // Nobody else may have signed in while the offer was loading.
  if ((await Purchases.getAppUserID()) !== userId) throw new StoreUserError('Store user changed');
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return isPro(customerInfo) ? 'success' : 'unlocking';
  } catch (e: any) {
    if (e?.userCancelled || isErrorCode(e, PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR)) return 'cancelled';
    if (isErrorCode(e, PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR)) return afterPending();
    if (isErrorCode(e, PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR)) {
      const outcome = await restorePurchases(userId);
      return outcome === 'none' ? 'unlocking' : outcome;
    }
    throw e;
  }
}

export async function restorePurchases(userId: string): Promise<PurchaseOutcome> {
  await identify(userId);
  try {
    return isPro(await Purchases.restorePurchases()) ? 'success' : 'none';
  } catch (e: any) {
    if (isErrorCode(e, PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR)) return afterPending();
    throw e;
  }
}

/** Whether the store says this user has Pro. `fresh` skips the SDK's cached answer. */
export async function checkPremiumStatus(userId: string, fresh = false): Promise<boolean> {
  const info = await identify(userId);
  if (isPro(info) || !fresh) return isPro(info);
  await Purchases.invalidateCustomerInfoCache();
  const latest = await Purchases.getCustomerInfo();
  return (await Purchases.getAppUserID()) === userId && isPro(latest);
}

/** Calls back when the store reports a change, such as a pending payment completing. */
export function onStoreUpdate(callback: () => void): () => void {
  Purchases.addCustomerInfoUpdateListener(callback);
  return () => { Purchases.removeCustomerInfoUpdateListener(callback); };
}
