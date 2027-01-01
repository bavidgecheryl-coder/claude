import { useQuery } from '@tanstack/react-query';

import {
    getDexPair,
    getNewDexPairs,
    getTokenPairs,
    getTopCryptoMarkets,
    getTrendingDexPairs,
    searchCryptoMarkets,
    searchDexPairs,
} from './crypto.backend';
import type { AppView } from './types';

const QUERY_OPTIONS = {
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
} as const;

export function useCryptoMarkets(query: string, enabled: boolean) {
    const trimmed = query.trim();
    return useQuery({
        queryKey: ['crypto-markets', trimmed],
        queryFn: () =>
            trimmed ? searchCryptoMarkets(trimmed) : getTopCryptoMarkets(),
        enabled,
        ...QUERY_OPTIONS,
    });
}

export function useDexPairs(
    view: AppView,
    query: string,
    chain: string,
    enabled: boolean,
) {
    const trimmed = query.trim();
    return useQuery({
        queryKey: ['dex-pairs', view, trimmed, chain],
        queryFn: () => {
            if (view === 'trending') {
                return getTrendingDexPairs(chain);
            }
            if (view === 'new') {
                return getNewDexPairs(chain);
            }
            return searchDexPairs(trimmed, chain);
        },
        enabled:
            enabled &&
            (view === 'trending' || view === 'new' || trimmed.length > 0),
        ...QUERY_OPTIONS,
    });
}

export function useDexPairDetail(
    chain: string | null,
    pairAddress: string | null,
) {
    return useQuery({
        queryKey: ['dex-pair', chain, pairAddress],
        queryFn: () => getDexPair(chain ?? '', pairAddress ?? ''),
        enabled: Boolean(chain && pairAddress),
        ...QUERY_OPTIONS,
    });
}

export function useTokenPairs(chain: string | null, tokenAddress: string | null) {
    return useQuery({
        queryKey: ['token-pairs', chain, tokenAddress],
        queryFn: () => getTokenPairs(chain ?? '', tokenAddress ?? ''),
        enabled: Boolean(chain && tokenAddress),
        ...QUERY_OPTIONS,
    });
}
