import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import {
  PurchaseOutcome, StoreUserError, checkPremiumStatus, onStoreUpdate, purchasePremium, restorePurchases,
} from '../lib/revenuecat';
import { supabase } from '../lib/supabase';
import { track } from '../lib/analytics';
import { useAuth } from './useAuth';

const PATIENCE = 10_000;

/** Resolves to null when there is no answer in time. Null means "don't know", never "no". */
function answer(work: PromiseLike<boolean>): Promise<boolean | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), PATIENCE);
    Promise.resolve(work).then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });
}

async function isPaidInDatabase(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('users').select('is_paid').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.is_paid === true;
}

/** Asks the server to confirm the purchase and record it. Returns whether it did. Retried on the next app start. */
async function syncPremium(): Promise<boolean> {
  const { data } = await supabase.functions.invoke('sync-premium', { body: {} }).catch(() => ({ data: null }));
  return data?.is_paid === true;
}

const PENDING: [string, string] = ['Payment pending', 'Your payment is waiting for approval. Pro unlocks by itself as soon as it goes through.'];
const UNLOCKING: [string, string] = ['Payment received', 'We’re still unlocking Pro. If it isn’t ready in a minute, tap Restore purchase. You won’t be charged again.'];
const STORE_LOGIN: [string, string] = ['Couldn’t connect to the store', 'You haven’t been charged. Check your connection and try again.'];

type PremiumContextType = {
  isPremium: boolean;
  /** Still checking, or a purchase or restore is under way. */
  loading: boolean;
  /** Waits for the check to finish. Ask this before sending anyone to Upgrade. */
  whenReady: () => Promise<boolean>;
  /** Both explain how it went themselves, and never throw. */
  purchase: () => Promise<void>;
  restore: () => Promise<void>;
  devToggle: () => void;
};

const PremiumContext = createContext<PremiumContextType>({
  isPremium: false, loading: true, whenReady: async () => false,
  purchase: async () => {}, restore: async () => {}, devToggle: () => {},
});

// Everything here is kept against a user id, so a slow answer for one account can't reach the next one.
export function PremiumProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [paidId, setPaidId] = useState<string | null>(null);
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  current.current = userId;
  const paid = useRef<string | null>(null);
  const busy = useRef<string | null>(null);
  const lastCheck = useRef<{ id: string; done: boolean; result: Promise<boolean | null> } | null>(null);

  const markPaid = useCallback((id: string) => {
    if (current.current !== id) return;
    paid.current = id;
    setPaidId(id);
  }, []);

  // Either source unlocks Pro. The client can't write is_paid; the server sets it after checking
  // the purchase with RevenueCat (see the sync-premium function).
  const check = useCallback((id: string, fresh = false): Promise<boolean | null> => {
    const run = async () => {
      const database = answer(isPaidInDatabase(id));
      const store = answer(checkPremiumStatus(id, fresh)).then(async (inStore) => {
        if (inStore) {
          markPaid(id);
          if (!(await database) && current.current === id) await syncPremium();
        }
        return inStore;
      });
      const inDatabase = await database;
      if (inDatabase) {
        markPaid(id);
        return true;
      }
      const inStore = await store;
      if (inStore) return true;
      return inDatabase === null || inStore === null ? null : false;
    };
    const entry = { id, done: false, result: run() };
    entry.result.finally(() => { entry.done = true; });
    lastCheck.current = entry;
    return entry.result;
  }, [markPaid]);

  useEffect(() => {
    paid.current = null;
    if (!userId) {
      setPaidId(null);
      return;
    }
    check(userId).then(() => { if (current.current === userId) setCheckedId(userId); });

    // A pending payment can complete at any time, here or while the app is in the background.
    const recheck = () => { if (paid.current !== userId && busy.current !== userId) check(userId, true); };
    const stopListening = onStoreUpdate(recheck);
    let wasAway = false;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background') wasAway = true;
      if (state === 'active' && wasAway) { wasAway = false; recheck(); }
    });
    return () => { stopListening(); appState.remove(); };
  }, [userId, check]);

  const whenReady = useCallback(async () => {
    const id = current.current;
    if (!id) return false;
    if (paid.current === id) return true;
    const last = lastCheck.current?.id === id ? lastCheck.current : null;
    // If an earlier check got no answer, ask again rather than turning a paying customer away.
    const result = last && (!last.done || (await last.result) !== null) ? await last.result : await check(id);
    return paid.current === id || result === true;
  }, [check]);

  /** Runs a purchase or restore, and tells the person how it went if they are still signed in. */
  const run = useCallback(async (
    action: (id: string) => Promise<PurchaseOutcome>,
    messages: Partial<Record<PurchaseOutcome, [string, string]>> & { failed: [string, string] },
  ): Promise<void> => {
    const id = current.current;
    if (!id || busy.current === id) return;
    busy.current = id;
    setBusyId(id);
    let message: [string, string] | undefined;
    try {
      const outcome = await action(id);
      if (current.current !== id) return;
      message = messages[outcome];
      if (outcome === 'success') {
        markPaid(id);
        syncPremium();
      } else if (outcome === 'unlocking' && (await syncPremium())) {
        markPaid(id);
        message = undefined;
      }
    } catch (e) {
      message = e instanceof StoreUserError ? STORE_LOGIN : messages.failed;
    } finally {
      if (busy.current === id) busy.current = null;
      setBusyId((b) => (b === id ? null : b));
    }
    if (message && current.current === id) Alert.alert(...message);
  }, [markPaid]);

  const purchase = useCallback(() => {
    track('purchase_started');
    return run(async (id) => {
      const outcome = await purchasePremium(id);
      if (outcome === 'success' && current.current === id) track('purchase_completed');
      return outcome;
    }, {
      unavailable: ['Pro isn’t available right now', 'The store has nothing to sell us at the moment. You haven’t been charged. Please try again later.'],
      pending: PENDING,
      unlocking: UNLOCKING,
      failed: ['The purchase didn’t go through', 'Check your connection and try again. If you were charged, tap Restore purchase.'],
    });
  }, [run]);

  const restore = useCallback(() => run(restorePurchases, {
    success: ['Welcome back to Pro', 'Your purchase has been restored.'],
    none: ['No purchase found', 'We couldn’t find a Pro purchase for this store account.'],
    pending: PENDING,
    unlocking: UNLOCKING,
    failed: ['Couldn’t restore', 'Check your connection and try again.'],
  }), [run]);

  const devToggle = useCallback(() => {
    paid.current = paid.current ? null : current.current;
    setPaidId(paid.current);
  }, []);

  const isPremium = !!userId && paidId === userId;
  const loading = !!userId && ((!isPremium && checkedId !== userId) || busyId === userId);
  const value = useMemo(
    () => ({ isPremium, loading, whenReady, purchase, restore, devToggle }),
    [isPremium, loading, whenReady, purchase, restore, devToggle],
  );
  return React.createElement(PremiumContext.Provider, { value }, children);
}

export function usePremium() {
  return useContext(PremiumContext);
}
