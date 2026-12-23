import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Alert } from 'react-native';
import {
  initializePurchases,
  checkPremiumStatus,
  purchasePremium,
  restorePurchases,
} from '../lib/revenuecat';
import { supabase } from '../lib/supabase';
import { track } from '../lib/analytics';
import { useAuth } from './useAuth';

/** Asks the server to confirm the purchase and record it. Retried on the next app start. */
async function syncPremium(): Promise<void> {
  await supabase.functions.invoke('sync-premium', { body: {} }).catch(() => {});
}

type PremiumContextType = {
  isPremium: boolean;
  loading: boolean;
  purchase: () => Promise<void>;
  restore: () => Promise<void>;
  devToggle: () => void;
};

const PremiumContext = createContext<PremiumContextType>({
  isPremium: false,
  loading: true,
  purchase: async () => {},
  restore: async () => {},
  devToggle: () => {},
});

export function PremiumProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [isPremium, setIsPremium] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!user) {
          if (!cancelled) setIsPremium(false);
          return;
        }

        const { data, error } = await supabase
          .from('users')
          .select('is_paid')
          .eq('id', user.id)
          .single();
        if (__DEV__) console.log('[Premium] Supabase is_paid raw:', data?.is_paid, '| user:', user.id, '| error:', error?.message);

        const dbPaid = data?.is_paid === true;
        if (!cancelled) setIsPremium(dbPaid);

        // Either source unlocks premium. The client can't write is_paid; the server sets it
        // after checking the purchase with RevenueCat (see the sync-premium function).
        let rcPaid = false;
        try {
          // The purchase SDK must be configured for this user before it can answer.
          await initializePurchases(user.id);
          rcPaid = await checkPremiumStatus();
        } catch (e: any) {
          if (__DEV__) console.log('[Premium] checkPremiumStatus failed:', e?.message ?? e);
        }
        if (__DEV__) console.log('[Premium] RC hasPremium:', rcPaid, '| DB is_paid:', dbPaid, '| resolved isPremium:', dbPaid || rcPaid);

        if (rcPaid && !cancelled) setIsPremium(true);
        if (rcPaid && !dbPaid) await syncPremium();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const purchase = useCallback(async () => {
    try {
      if (__DEV__) console.log('[Premium] purchase() called');
      setLoading(true);
      track('purchase_started');
      const result = await purchasePremium();
      if (__DEV__) console.log('[Premium] purchasePremium returned:', result);
      if (result === 'success') {
        setIsPremium(true);
        track('purchase_completed');
        await syncPremium();
      } else if (result === 'pending') {
        Alert.alert(
          'Payment processing',
          'Your purchase is being processed. You\'ll get access as soon as it completes.',
        );
      }
      // 'not_entitled' → silent (user canceled or no offering)
    } catch (e: any) {
      if (__DEV__) console.log('[Premium] purchase error:', e?.code, e?.message, e);
      // Backing out of the store sheet isn't an error; UpgradeScreen alerts on anything else.
      if (!e?.userCancelled) throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const restore = useCallback(async () => {
    try {
      setLoading(true);
      const result = await restorePurchases();
      if (result === 'success') {
        setIsPremium(true);
        await syncPremium();
        Alert.alert('Restored', 'Your premium access has been restored.');
      } else if (result === 'pending') {
        Alert.alert(
          'Payment processing',
          'Your purchase is being processed. You\'ll get access as soon as it completes.',
        );
      } else {
        Alert.alert('No purchase found', 'We couldn\'t find a previous purchase for this account.');
      }
    } catch (e: any) {
      Alert.alert('Restore failed', e.message ?? 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  const devToggle = useCallback(() => {
    setIsPremium((prev) => {
      const next = !prev;
      Alert.alert('Dev Mode', `Premium ${next ? 'enabled' : 'disabled'}`);
      return next;
    });
  }, []);

  const value = { isPremium, loading, purchase, restore, devToggle };

  return React.createElement(PremiumContext.Provider, { value }, children);
}

export function usePremium() {
  return useContext(PremiumContext);
}
