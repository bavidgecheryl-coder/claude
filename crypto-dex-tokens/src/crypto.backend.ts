import { request } from '@datadog/action-catalog/http/http';

import type {
    CryptoMarket,
    DexChainId,
    DexPair,
    DexToken,
    DexTokenProfile,
} from './types';
import { DEX_CHAINS } from './types';

const MAX_QUERY_LENGTH = 80;
const MAX_ADDRESS_LENGTH = 128;
const CHAIN_IDS = new Set<string>(
    DEX_CHAINS.map((chain) => chain.value).filter((value) => value !== 'all'),
);

function asRecord(value: unknown): Record<string, unknown> | null {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    return null;
}

function asString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === 'string' && value.trim()) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function cleanQuery(query: unknown): string {
    if (typeof query !== 'string') {
        throw new Error('Search query must be text.');
    }
    const clean = query.trim().slice(0, MAX_QUERY_LENGTH);
    if (!clean) {
        throw new Error('Enter a token name, symbol, or contract address.');
    }
    return clean;
}

function cleanChain(chain: unknown): DexChainId {
    if (chain == null || chain === '' || chain === 'all') {
        return 'all';
    }
    if (typeof chain !== 'string' || !CHAIN_IDS.has(chain)) {
        throw new Error('Choose a supported chain.');
    }
    return chain as DexChainId;
}

function cleanAddress(value: unknown, label: string): string {
    if (typeof value !== 'string') {
        throw new Error(`${label} must be text.`);
    }
    const clean = value.trim();
    if (
        !clean ||
        clean.length > MAX_ADDRESS_LENGTH ||
        !/^[A-Za-z0-9]+$/.test(clean)
    ) {
        throw new Error(`Enter a valid ${label.toLowerCase()}.`);
    }
    return clean;
}

function httpsUrl(value: unknown): string | null {
    const text = asString(value);
    if (!text) {
        return null;
    }
    try {
        return new URL(text).protocol === 'https:' ? text : null;
    } catch {
        return null;
    }
}

async function getJson(url: string): Promise<unknown> {
    try {
        const response = await request({
            inputs: {
                verb: 'GET',
                url,
                responseParsing: 'json',
                errorOnStatus: ['400-599'],
                requestHeaders: [{ key: 'Accept', value: ['application/json'] }],
            },
        });
        return response.body;
    } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message.includes('429')) {
            throw new Error(
                'The free public API is rate-limited. Wait a minute and try again.',
            );
        }
        throw new Error('Unable to load data from the free public API.');
    }
}

function parseMarket(value: unknown): CryptoMarket | null {
    const row = asRecord(value);
    const id = asString(row?.id);
    const symbol = asString(row?.symbol);
    const name = asString(row?.name);
    if (!row || !id || !symbol || !name) {
        return null;
    }
    return {
        id,
        symbol: symbol.toUpperCase(),
        name,
        image: httpsUrl(row.image),
        currentPrice: asNumber(row.current_price),
        marketCap: asNumber(row.market_cap),
        marketCapRank: asNumber(row.market_cap_rank),
        totalVolume: asNumber(row.total_volume),
        priceChangePercentage24h: asNumber(row.price_change_percentage_24h),
        high24h: asNumber(row.high_24h),
        low24h: asNumber(row.low_24h),
    };
}

function parseToken(value: unknown): DexToken | null {
    const row = asRecord(value);
    const address = asString(row?.address);
    const name = asString(row?.name);
    const symbol = asString(row?.symbol);
    if (!address || !name || !symbol) {
        return null;
    }
    return { address, name, symbol };
}

function parsePair(value: unknown): DexPair | null {
    const row = asRecord(value);
    const chainId = asString(row?.chainId);
    const dexId = asString(row?.dexId);
    const pairAddress = asString(row?.pairAddress);
    const baseToken = parseToken(row?.baseToken);
    const quoteToken = parseToken(row?.quoteToken);
    if (!row || !chainId || !dexId || !pairAddress || !baseToken || !quoteToken) {
        return null;
    }
    const liquidity = asRecord(row.liquidity);
    const volume = asRecord(row.volume);
    const priceChange = asRecord(row.priceChange);
    const txns = asRecord(row.txns);
    const txns24h = asRecord(txns?.h24);
    const info = asRecord(row.info);
    const labels = asArray(row.labels)
        .map((label) => asString(label))
        .filter((label): label is string => Boolean(label));

    return {
        chainId,
        dexId,
        url: httpsUrl(row.url),
        pairAddress,
        labels,
        baseToken,
        quoteToken,
        priceUsd: asNumber(row.priceUsd),
        priceNative: asString(row.priceNative),
        liquidityUsd: asNumber(liquidity?.usd),
        volume24h: asNumber(volume?.h24),
        priceChange24h: asNumber(priceChange?.h24),
        fdv: asNumber(row.fdv),
        marketCap: asNumber(row.marketCap),
        pairCreatedAt: asNumber(row.pairCreatedAt),
        imageUrl: httpsUrl(info?.imageUrl),
        buys24h: asNumber(txns24h?.buys),
        sells24h: asNumber(txns24h?.sells),
    };
}

function parsePairs(value: unknown): DexPair[] {
    const root = asRecord(value);
    const list = Array.isArray(value) ? value : asArray(root?.pairs);
    return list
        .map((item) => parsePair(item))
        .filter((item): item is DexPair => Boolean(item));
}

function parseProfile(value: unknown): DexTokenProfile | null {
    const row = asRecord(value);
    const chainId = asString(row?.chainId);
    const tokenAddress = asString(row?.tokenAddress);
    if (!row || !chainId || !tokenAddress) {
        return null;
    }
    return {
        chainId,
        tokenAddress,
        url: httpsUrl(row.url),
        icon: httpsUrl(row.icon),
        description: asString(row.description),
        boostAmount: asNumber(row.totalAmount) ?? asNumber(row.amount),
    };
}

function bestPairForToken(pairs: DexPair[], tokenAddress: string): DexPair | null {
    const matches = pairs.filter(
        (pair) =>
            pair.baseToken.address.toLowerCase() === tokenAddress.toLowerCase(),
    );
    const pool = matches.length > 0 ? matches : pairs;
    return (
        [...pool].sort(
            (left, right) => (right.liquidityUsd ?? 0) - (left.liquidityUsd ?? 0),
        )[0] ?? null
    );
}

async function hydrateProfiles(
    profiles: DexTokenProfile[],
    chain: DexChainId,
): Promise<DexPair[]> {
    const filtered =
        chain === 'all'
            ? profiles
            : profiles.filter((profile) => profile.chainId === chain);
    const byChain = new Map<string, string[]>();
    for (const profile of filtered) {
        const addresses = byChain.get(profile.chainId) ?? [];
        if (!addresses.includes(profile.tokenAddress) && addresses.length < 30) {
            addresses.push(profile.tokenAddress);
            byChain.set(profile.chainId, addresses);
        }
    }

    const pairs: DexPair[] = [];
    for (const [chainId, addresses] of byChain) {
        const body = await getJson(
            `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chainId)}/${addresses.map(encodeURIComponent).join(',')}`,
        );
        const chainPairs = parsePairs(body);
        for (const address of addresses) {
            const best = bestPairForToken(
                chainPairs.filter((pair) => pair.chainId === chainId),
                address,
            );
            if (best) {
                pairs.push(best);
            }
        }
    }
    return pairs;
}

export async function getTopCryptoMarkets(): Promise<CryptoMarket[]> {
    const body = await getJson(
        'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=false&price_change_percentage=24h',
    );
    return asArray(body)
        .map((item) => parseMarket(item))
        .filter((item): item is CryptoMarket => Boolean(item));
}

export async function searchCryptoMarkets(query: string): Promise<CryptoMarket[]> {
    const clean = cleanQuery(query);
    const searchBody = asRecord(
        await getJson(
            `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(clean)}`,
        ),
    );
    const ids = asArray(searchBody?.coins)
        .map((item) => asString(asRecord(item)?.id))
        .filter((id): id is string => Boolean(id))
        .slice(0, 25);
    if (ids.length === 0) {
        return [];
    }
    const body = await getJson(
        `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids.map(encodeURIComponent).join(',')}&sparkline=false&price_change_percentage=24h`,
    );
    return asArray(body)
        .map((item) => parseMarket(item))
        .filter((item): item is CryptoMarket => Boolean(item));
}

export async function searchDexPairs(
    query: string,
    chain: string = 'all',
): Promise<DexPair[]> {
    const clean = cleanQuery(query);
    const selectedChain = cleanChain(chain);
    const pairs = parsePairs(
        await getJson(
            `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(clean)}`,
        ),
    );
    return selectedChain === 'all'
        ? pairs
        : pairs.filter((pair) => pair.chainId === selectedChain);
}

export async function getTrendingDexPairs(
    chain: string = 'all',
): Promise<DexPair[]> {
    const selectedChain = cleanChain(chain);
    const profiles = asArray(
        await getJson('https://api.dexscreener.com/token-boosts/top/v1'),
    )
        .map((item) => parseProfile(item))
        .filter((item): item is DexTokenProfile => Boolean(item));
    return hydrateProfiles(profiles, selectedChain);
}

export async function getNewDexPairs(chain: string = 'all'): Promise<DexPair[]> {
    const selectedChain = cleanChain(chain);
    const profiles = asArray(
        await getJson('https://api.dexscreener.com/token-profiles/latest/v1'),
    )
        .map((item) => parseProfile(item))
        .filter((item): item is DexTokenProfile => Boolean(item));
    return hydrateProfiles(profiles, selectedChain);
}

export async function getDexPair(
    chain: string,
    pairAddress: string,
): Promise<DexPair | null> {
    const selectedChain = cleanChain(chain);
    if (selectedChain === 'all') {
        throw new Error('Choose a chain for this pair.');
    }
    const address = cleanAddress(pairAddress, 'Pair address');
    const pairs = parsePairs(
        await getJson(
            `https://api.dexscreener.com/latest/dex/pairs/${encodeURIComponent(selectedChain)}/${encodeURIComponent(address)}`,
        ),
    );
    return pairs[0] ?? null;
}

export async function getTokenPairs(
    chain: string,
    tokenAddress: string,
): Promise<DexPair[]> {
    const selectedChain = cleanChain(chain);
    if (selectedChain === 'all') {
        throw new Error('Choose a chain for this token.');
    }
    const address = cleanAddress(tokenAddress, 'Token address');
    return parsePairs(
        await getJson(
            `https://api.dexscreener.com/token-pairs/v1/${encodeURIComponent(selectedChain)}/${encodeURIComponent(address)}`,
        ),
    );
}
