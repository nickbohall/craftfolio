-- Clients can no longer mark themselves as paid; only the sync-premium function can.
-- Apply this only once sync-premium has REVENUECAT_API_KEY and RevenueCat's webhook points at it.
-- Until then v1.0.0 relies on writing is_paid itself, and buyers would lose Pro on restart.
revoke update (is_paid) on public.users from authenticated;
