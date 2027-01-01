export type AppView = 'markets' | 'dex' | 'trending' | 'new';

export type CryptoMarket = {
    id: string;
    symbol: string;
    name: string;
    image: string | null;
    currentPrice: number | null;
    marketCap: number | null;
    marketCapRank: number | null;
    totalVolume: number | null;
    priceChangePercentage24h: number | null;
    high24h: number | null;
    low24h: number | null;
};

export type DexToken = {
    address: string;
    name: string;
    symbol: string;
};

export type DexPair = {
    chainId: string;
    dexId: string;
    url: string | null;
    pairAddress: string;
    labels: string[];
    baseToken: DexToken;
    quoteToken: DexToken;
    priceUsd: number | null;
    priceNative: string | null;
    liquidityUsd: number | null;
    volume24h: number | null;
    priceChange24h: number | null;
    fdv: number | null;
    marketCap: number | null;
    pairCreatedAt: number | null;
    imageUrl: string | null;
    buys24h: number | null;
    sells24h: number | null;
};

export type DexTokenProfile = {
    chainId: string;
    tokenAddress: string;
    url: string | null;
    icon: string | null;
    description: string | null;
    boostAmount: number | null;
};

export const APP_VIEWS: AppView[] = ['markets', 'dex', 'trending', 'new'];

export const DEX_CHAINS = [
    { value: 'all', label: 'All chains' },
    { value: 'solana', label: 'Solana' },
    { value: 'ethereum', label: 'Ethereum' },
    { value: 'base', label: 'Base' },
    { value: 'bsc', label: 'BNB Chain' },
    { value: 'arbitrum', label: 'Arbitrum' },
    { value: 'polygon', label: 'Polygon' },
    { value: 'avalanche', label: 'Avalanche' },
    { value: 'optimism', label: 'Optimism' },
    { value: 'sui', label: 'Sui' },
    { value: 'ton', label: 'TON' },
    { value: 'blast', label: 'Blast' },
] as const;

export type DexChainId = (typeof DEX_CHAINS)[number]['value'];
