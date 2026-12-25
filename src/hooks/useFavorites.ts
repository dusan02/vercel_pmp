'use client';

import { useCallback, useMemo, useEffect } from 'react';
import { useUserPreferences } from './useUserPreferences';
import { useSession } from 'next-auth/react';
import { event } from '@/lib/ga';

// Module-level deduplication: multiple mounted components call useFavorites()
// (Header, BottomNav, Favorites, Portfolio, Analysis). Syncing once per user
// session eliminates the 3-7x duplicate POST/GET /api/user/favorites storm.
let syncedUserId: string | null = null;
let inflightSyncUserId: string | null = null;
let inflightSyncPromise: Promise<string[] | null> | null = null;

async function syncFavoritesOnce(userId: string, base: string[]): Promise<string[] | null> {
  if (syncedUserId === userId) return null;
  if (inflightSyncUserId === userId && inflightSyncPromise) {
    return inflightSyncPromise;
  }
  inflightSyncUserId = userId;
  inflightSyncPromise = (async () => {
    try {
      if (base.length > 0) {
        await fetch('/api/user/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync', favorites: base })
        });
      }
      const res = await fetch('/api/user/favorites');
      if (res.ok) {
        const data = await res.json();
        syncedUserId = userId;
        if (data.favorites && Array.isArray(data.favorites)) {
          return data.favorites as string[];
        }
      }
      return null;
    } catch (e) {
      console.error('Error syncing favorites:', e);
      return null;
    } finally {
      if (inflightSyncUserId === userId) {
        inflightSyncUserId = null;
        inflightSyncPromise = null;
      }
    }
  })();
  return inflightSyncPromise;
}

export function useFavorites() {
  const { data: session } = useSession();
  const {
    preferences,
    hasConsent,
    isLoaded,
    addFavorite: addPrefFavorite,
    removeFavorite: removePrefFavorite,
    toggleFavorite: togglePrefFavorite,
    applyServerFavorites
  } = useUserPreferences();

  // Sync with DB once per login session (deduplicated across all hook consumers)
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      syncedUserId = null;
      return;
    }
    if (!isLoaded || syncedUserId === userId) return;
    const base = preferences.favorites;
    let cancelled = false;
    syncFavoritesOnce(userId, base).then((serverFavs) => {
      if (!cancelled && serverFavs) {
        applyServerFavorites(serverFavs, base);
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, isLoaded]);

  // Add favorite
  const addFavorite = useCallback(async (ticker: string) => {
    // Update local state immediately (optimistic)
    addPrefFavorite(ticker);

    // If logged in, update DB
    if (session?.user?.id) {
      try {
        const res = await fetch('/api/user/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'add', ticker })
        });
        if (!res.ok) console.warn(`⚠️ favorite add failed for ${ticker} (HTTP ${res.status}) — local only`);
      } catch (e) {
        console.error('Failed to add favorite to DB:', e);
        // Could revert local state here if strict consistency needed
      }
    }
    return true;
  }, [hasConsent, addPrefFavorite, session?.user?.id]);

  // Remove favorite
  const removeFavorite = useCallback(async (ticker: string) => {
    // Update local state immediately
    removePrefFavorite(ticker);

    // If logged in, update DB
    if (session?.user?.id) {
      try {
        const res = await fetch('/api/user/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'remove', ticker })
        });
        if (!res.ok) console.warn(`⚠️ favorite remove failed for ${ticker} (HTTP ${res.status}) — local only`);
      } catch (e) {
        console.error('Failed to remove favorite from DB:', e);
      }
    }
    return true;
  }, [hasConsent, removePrefFavorite, session?.user?.id]);

  // Toggle favorite status
  const toggleFavorite = useCallback(async (ticker: string) => {
    const isFav = preferences.favorites.includes(ticker);
    const enabled = !isFav;
    
    // Track favorite toggle event
    event('favorite_toggle', {
      ticker,
      enabled,
      click_source: 'favorites_section'
    });

    if (isFav) {
      return removeFavorite(ticker);
    } else {
      return addFavorite(ticker);
    }
  }, [hasConsent, preferences.favorites, addFavorite, removeFavorite]);

  // Convert string array to objects for backward compatibility if needed by consumers
  const favorites = useMemo(() =>
    preferences.favorites.map(ticker => ({
      ticker,
      added_at: new Date().toISOString()
    })),
    [preferences.favorites]
  );

  return {
    favorites, // Returns array of objects { ticker, added_at }
    favoriteTickers: preferences.favorites, // Returns string array
    loading: false,
    addFavorite,
    removeFavorite,
    toggleFavorite,
    isFavorite: (ticker: string) => preferences.favorites.includes(ticker),
    refresh: () => { },
  };
} 