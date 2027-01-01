import './App.css';

import { Button } from '@datadog/druids/form/Button';
import { InputSearch } from '@datadog/druids/form/InputSearch';
import { Select } from '@datadog/druids/form/Select';
import { RefreshIcon } from '@datadog/druids/icons/Refresh';
import { SearchIcon } from '@datadog/druids/icons/Search';
import { Grid } from '@datadog/druids/layout/Grid';
import { Spacing } from '@datadog/druids/layout/Spacing';
import { CalloutValue } from '@datadog/druids/measures/CalloutValue';
import { MessageBox } from '@datadog/druids/misc/MessageBox';
import { ProminentTabList } from '@datadog/druids/nav/ProminentTabList';
import { ChangePill } from '@datadog/druids/pills/ChangePill';
import { Table, type TableColumn } from '@datadog/druids/table/Table';
import { Text } from '@datadog/druids/typography/Text';
import { useCallback, useEffect, useMemo, useState } from 'react';

import datadogAppConfig from '../datadog-app.config.json';
import {
    formatCount,
    formatPercent,
    formatUsd,
    isHttpsUrl,
    shortAddress,
} from './format';
import type { AppView, CryptoMarket, DexPair } from './types';
import { APP_VIEWS, DEX_CHAINS } from './types';
import {
    useCryptoMarkets,
    useDexPairDetail,
    useDexPairs,
    useTokenPairs,
} from './useMarketData';

const VIEW_TABS = [
    { value: 'markets' as const, label: 'Crypto markets' },
    { value: 'dex' as const, label: 'DEX search' },
    { value: 'trending' as const, label: 'Trending DEX' },
    { value: 'new' as const, label: 'New DEX tokens' },
];

function isAppView(value: string | null): value is AppView {
    return APP_VIEWS.includes(value as AppView);
}

function publicErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (message.toLowerCase().includes('rate-limited')) {
        return 'The free public API is rate-limited. Wait a minute and try again.';
    }
    if (
        message.includes('Auth credentials') ||
        message.includes('DD_API_KEY') ||
        message.includes('executeAction')
    ) {
        return 'Live prices load through this Datadog App’s backend. Open the app in Datadog, or start local dev with Datadog credentials.';
    }
    return message || 'The free public API request failed.';
}

function readSearchState() {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    return {
        view: isAppView(viewParam) ? viewParam : 'markets',
        query: params.get('q')?.trim() ?? '',
        chain: params.get('chain')?.trim() || 'all',
        pair: params.get('pair')?.trim() || null,
        token: params.get('token')?.trim() || null,
        coin: params.get('coin')?.trim() || null,
    };
}

function TokenLabel({
    name,
    symbol,
    image,
}: {
    name: string;
    symbol: string;
    image: string | null;
}) {
    return (
        <div className="crypto-token">
            {isHttpsUrl(image) ? (
                <img src={image} alt="" />
            ) : (
                <span aria-hidden="true">●</span>
            )}
            <div>
                <Text as="div" size="sm" weight="bold">
                    {symbol}
                </Text>
                <Text as="div" size="xs" variant="secondary">
                    {name}
                </Text>
            </div>
        </div>
    );
}

function ChangeCell({ value }: { value: unknown }) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return <Text size="sm">—</Text>;
    }
    return (
        <ChangePill
            value={Math.abs(value).toFixed(2)}
            suffix="%"
            direction={value > 0 ? 'up' : value < 0 ? 'down' : 'flat'}
            level={value > 0 ? 'success' : value < 0 ? 'danger' : 'default'}
        />
    );
}

function App() {
    const [initial] = useState(readSearchState);
    const [view, setView] = useState<AppView>(initial.view);
    const [queries, setQueries] = useState<Record<AppView, string>>({
        markets: initial.view === 'markets' ? initial.query : '',
        dex: initial.view === 'dex' ? initial.query : '',
        trending: '',
        new: '',
    });
    const [draftQueries, setDraftQueries] = useState<Record<AppView, string>>({
        markets: initial.view === 'markets' ? initial.query : '',
        dex: initial.view === 'dex' ? initial.query : '',
        trending: '',
        new: '',
    });
    const query = queries[view];
    const draftQuery = draftQueries[view];
    const showSearch = view === 'markets' || view === 'dex';
    const [chain, setChain] = useState(initial.chain);
    const [selectedCoinId, setSelectedCoinId] = useState<string | null>(
        initial.coin,
    );
    const [selectedPairKey, setSelectedPairKey] = useState<{
        chainId: string;
        pairAddress: string;
    } | null>(
        initial.pair && initial.chain && initial.chain !== 'all'
            ? { chainId: initial.chain, pairAddress: initial.pair }
            : null,
    );
    const [selectedToken, setSelectedToken] = useState<{
        chainId: string;
        tokenAddress: string;
    } | null>(
        initial.token && initial.chain && initial.chain !== 'all'
            ? { chainId: initial.chain, tokenAddress: initial.token }
            : null,
    );

    const marketsQuery = useCryptoMarkets(query, view === 'markets');
    const dexQuery = useDexPairs(view, query, chain, view !== 'markets');
    const pairDetailQuery = useDexPairDetail(
        selectedPairKey?.chainId ?? null,
        selectedPairKey?.pairAddress ?? null,
    );
    const tokenPairsQuery = useTokenPairs(
        selectedToken?.chainId ?? null,
        selectedToken?.tokenAddress ?? null,
    );

    const selectedMarket =
        marketsQuery.data?.find((market) => market.id === selectedCoinId) ??
        null;
    const selectedPair =
        pairDetailQuery.data ??
        dexQuery.data?.find(
            (pair) =>
                pair.chainId === selectedPairKey?.chainId &&
                pair.pairAddress === selectedPairKey?.pairAddress,
        ) ??
        null;

    useEffect(() => {
        const url = new URL(window.location.href);
        url.searchParams.set('view', view);
        if (showSearch && query) {
            url.searchParams.set('q', query);
        } else {
            url.searchParams.delete('q');
        }
        if (view !== 'markets' && chain !== 'all') {
            url.searchParams.set('chain', chain);
        } else if (selectedPairKey) {
            url.searchParams.set('chain', selectedPairKey.chainId);
        } else {
            url.searchParams.delete('chain');
        }
        if (selectedCoinId && view === 'markets') {
            url.searchParams.set('coin', selectedCoinId);
        } else {
            url.searchParams.delete('coin');
        }
        if (selectedPairKey) {
            url.searchParams.set('pair', selectedPairKey.pairAddress);
        } else {
            url.searchParams.delete('pair');
        }
        if (selectedToken) {
            url.searchParams.set('token', selectedToken.tokenAddress);
        } else {
            url.searchParams.delete('token');
        }
        const nextUrl = url.toString();
        if (nextUrl !== window.location.href) {
            window.history.replaceState(null, '', nextUrl);
        }
    }, [
        view,
        query,
        chain,
        selectedCoinId,
        selectedPairKey,
        selectedToken,
        showSearch,
    ]);

    const submitSearch = useCallback(() => {
        const next = draftQuery.trim();
        setQueries((current) => ({ ...current, [view]: next }));
        setSelectedCoinId(null);
        setSelectedPairKey(null);
        setSelectedToken(null);
    }, [draftQuery, view]);

    const marketColumns = useMemo<TableColumn<CryptoMarket>[]>(
        () => [
            {
                Header: '#',
                accessor: 'marketCapRank',
                width: 50,
                Cell: ({ value }: { value: unknown }) =>
                    formatCount(value),
            },
            {
                Header: 'Asset',
                accessor: 'name',
                Cell: ({ row }: { row: { original: CryptoMarket } }) => (
                    <TokenLabel
                        name={row.original.name}
                        symbol={row.original.symbol}
                        image={row.original.image}
                    />
                ),
            },
            {
                Header: 'Price',
                accessor: 'currentPrice',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
            {
                Header: '24h',
                accessor: 'priceChangePercentage24h',
                Cell: ({ value }: { value: unknown }) => (
                    <ChangeCell value={value} />
                ),
            },
            {
                Header: 'Market cap',
                accessor: 'marketCap',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
            {
                Header: 'Volume',
                accessor: 'totalVolume',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
        ],
        [],
    );

    const pairColumns = useMemo<TableColumn<DexPair>[]>(
        () => [
            {
                Header: 'Token',
                accessor: (row) => row.baseToken.symbol,
                Cell: ({ row }: { row: { original: DexPair } }) => (
                    <TokenLabel
                        name={row.original.baseToken.name}
                        symbol={row.original.baseToken.symbol}
                        image={row.original.imageUrl}
                    />
                ),
            },
            {
                Header: 'Pair',
                accessor: (row) =>
                    `${row.baseToken.symbol}/${row.quoteToken.symbol}`,
            },
            {
                Header: 'Chain',
                accessor: 'chainId',
            },
            {
                Header: 'DEX',
                accessor: 'dexId',
            },
            {
                Header: 'Price',
                accessor: 'priceUsd',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
            {
                Header: '24h',
                accessor: 'priceChange24h',
                Cell: ({ value }: { value: unknown }) => (
                    <ChangeCell value={value} />
                ),
            },
            {
                Header: 'Liquidity',
                accessor: 'liquidityUsd',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
            {
                Header: 'Volume',
                accessor: 'volume24h',
                type: 'numeric',
                Cell: ({ value }: { value: unknown }) => formatUsd(value),
            },
        ],
        [],
    );

    const activeError =
        view === 'markets' ? marketsQuery.error : dexQuery.error;
    const isRefreshing =
        view === 'markets' ? marketsQuery.isFetching : dexQuery.isFetching;

    return (
        <Spacing as="main" padding="lg" className="crypto-shell">
            <Text as="h1" size="xl" weight="bold" marginBottom="xs">
                {datadogAppConfig.name}
            </Text>
            <Text as="p" size="sm" variant="secondary" marginBottom="md">
                Free crypto prices and DEX token pairs from CoinGecko and
                DexScreener. No API keys required.
            </Text>

            <ProminentTabList
                tabs={VIEW_TABS}
                selectedTab={view}
                onTabChange={(next) => {
                    setView(next);
                    setSelectedCoinId(null);
                    setSelectedPairKey(null);
                    setSelectedToken(null);
                }}
                marginBottom="md"
            />

            <form
                className={
                    showSearch
                        ? view === 'markets'
                            ? 'crypto-toolbar crypto-toolbar-markets'
                            : 'crypto-toolbar'
                        : 'crypto-toolbar crypto-toolbar-filter'
                }
                onSubmit={(event) => {
                    event.preventDefault();
                    if (showSearch) {
                        submitSearch();
                    }
                }}
            >
                {showSearch ? (
                    <InputSearch
                        isFullWidth
                        value={draftQuery}
                        onChange={(event) =>
                            setDraftQueries((current) => ({
                                ...current,
                                [view]: event.target.value,
                            }))
                        }
                        placeholder={
                            view === 'markets'
                                ? 'Search Bitcoin, ETH, Solana…'
                                : 'Search token, symbol, or contract address'
                        }
                    />
                ) : null}
                {view !== 'markets' ? (
                    <Select
                        value={chain}
                        options={[...DEX_CHAINS]}
                        onChange={(option) => {
                            const next =
                                option &&
                                typeof option === 'object' &&
                                'value' in option
                                    ? String(option.value)
                                    : 'all';
                            setChain(next);
                            setSelectedPairKey(null);
                            setSelectedToken(null);
                        }}
                        searchable={false}
                        clearable={false}
                    />
                ) : null}
                {showSearch ? (
                    <Button
                        type="submit"
                        isPrimary
                        icon={SearchIcon}
                        label={
                            view === 'markets' && !draftQuery
                                ? 'Refresh'
                                : 'Search'
                        }
                    />
                ) : null}
            </form>

            <Spacing marginBottom="md">
                <Button
                    size="sm"
                    icon={RefreshIcon}
                    label="Reload"
                    isLoading={isRefreshing}
                    onClick={() => {
                        if (view === 'markets') {
                            void marketsQuery.refetch();
                        } else {
                            void dexQuery.refetch();
                        }
                    }}
                />
            </Spacing>

            {activeError ? (
                <MessageBox level="danger" title="Could not load data" marginBottom="md">
                    {publicErrorMessage(activeError)}
                </MessageBox>
            ) : null}

            {view === 'markets' ? (
                <Table
                    data={marketsQuery.data}
                    columns={marketColumns}
                    isLoading={marketsQuery.isLoading}
                    isScrollable
                    getRowId={(row) => row.id}
                    isRowSelected={(row) => row.original.id === selectedCoinId}
                    rowActions={(row) => ({
                        onClick: () => setSelectedCoinId(row.original.id),
                    })}
                    emptyState={{
                        title: query
                            ? 'No matching coins'
                            : 'No market data yet',
                        subtitle:
                            'Try another name or symbol, then search again.',
                    }}
                    aria-label="Crypto markets"
                />
            ) : (
                <Table
                    data={dexQuery.data}
                    columns={pairColumns}
                    isLoading={dexQuery.isLoading}
                    isScrollable
                    getRowId={(row) => `${row.chainId}:${row.pairAddress}`}
                    isRowSelected={(row) =>
                        row.original.chainId === selectedPairKey?.chainId &&
                        row.original.pairAddress === selectedPairKey?.pairAddress
                    }
                    rowActions={(row) => ({
                        onClick: () => {
                            setSelectedPairKey({
                                chainId: row.original.chainId,
                                pairAddress: row.original.pairAddress,
                            });
                            setSelectedToken({
                                chainId: row.original.chainId,
                                tokenAddress: row.original.baseToken.address,
                            });
                        },
                    })}
                    emptyState={{
                        title:
                            view === 'dex' && !query
                                ? 'Search for a DEX token'
                                : 'No DEX pairs found',
                        subtitle:
                            view === 'dex' && !query
                                ? 'Enter a token name, symbol, or contract address.'
                                : 'Try another query or chain filter.',
                    }}
                    aria-label="DEX pairs"
                />
            )}

            {selectedMarket ? (
                <div className="crypto-detail">
                    <TokenLabel
                        name={selectedMarket.name}
                        symbol={selectedMarket.symbol}
                        image={selectedMarket.image}
                    />
                    <div className="crypto-metrics">
                        <CalloutValue
                            label="Price"
                            value={formatUsd(selectedMarket.currentPrice)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h change"
                            value={formatPercent(
                                selectedMarket.priceChangePercentage24h,
                            )}
                            size="md"
                            level={
                                (selectedMarket.priceChangePercentage24h ?? 0) >=
                                0
                                    ? 'success'
                                    : 'danger'
                            }
                        />
                        <CalloutValue
                            label="Market cap"
                            value={formatUsd(selectedMarket.marketCap)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h volume"
                            value={formatUsd(selectedMarket.totalVolume)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h high"
                            value={formatUsd(selectedMarket.high24h)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h low"
                            value={formatUsd(selectedMarket.low24h)}
                            size="md"
                        />
                    </div>
                    <Button
                        href={`https://www.coingecko.com/en/coins/${encodeURIComponent(selectedMarket.id)}`}
                        isExternal
                        size="sm"
                        label="Open on CoinGecko"
                    />
                </div>
            ) : null}

            {selectedPair ? (
                <div className="crypto-detail">
                    <TokenLabel
                        name={`${selectedPair.baseToken.name} / ${selectedPair.quoteToken.symbol}`}
                        symbol={selectedPair.baseToken.symbol}
                        image={selectedPair.imageUrl}
                    />
                    <Text as="p" size="xs" variant="secondary" marginTop="xs">
                        {selectedPair.chainId} · {selectedPair.dexId} · pair{' '}
                        {shortAddress(selectedPair.pairAddress)} · token{' '}
                        {shortAddress(selectedPair.baseToken.address)}
                    </Text>
                    <div className="crypto-metrics">
                        <CalloutValue
                            label="Price"
                            value={formatUsd(selectedPair.priceUsd)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h change"
                            value={formatPercent(selectedPair.priceChange24h)}
                            size="md"
                        />
                        <CalloutValue
                            label="Liquidity"
                            value={formatUsd(selectedPair.liquidityUsd)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h volume"
                            value={formatUsd(selectedPair.volume24h)}
                            size="md"
                        />
                        <CalloutValue
                            label="FDV"
                            value={formatUsd(selectedPair.fdv)}
                            size="md"
                        />
                        <CalloutValue
                            label="24h buys / sells"
                            value={`${formatCount(selectedPair.buys24h)} / ${formatCount(selectedPair.sells24h)}`}
                            size="md"
                        />
                    </div>
                    {selectedPair.url ? (
                        <Button
                            href={selectedPair.url}
                            isExternal
                            size="sm"
                            label="Open on DexScreener"
                        />
                    ) : null}
                    {tokenPairsQuery.data && tokenPairsQuery.data.length > 1 ? (
                        <Spacing as="div" marginTop="md">
                            <Text
                                as="h2"
                                size="md"
                                weight="bold"
                                marginBottom="sm"
                            >
                                Other pools for this token
                            </Text>
                            <Grid columns={1} gap="sm">
                                {tokenPairsQuery.data.slice(0, 6).map((pair) => (
                                    <Button
                                        key={`${pair.chainId}:${pair.pairAddress}`}
                                        isBorderless
                                        label={`${pair.dexId} · ${pair.baseToken.symbol}/${pair.quoteToken.symbol} · ${formatUsd(pair.liquidityUsd)} liquidity`}
                                        onClick={() =>
                                            setSelectedPairKey({
                                                chainId: pair.chainId,
                                                pairAddress: pair.pairAddress,
                                            })
                                        }
                                    />
                                ))}
                            </Grid>
                        </Spacing>
                    ) : null}
                </div>
            ) : null}

            <Text as="p" size="xs" variant="secondary" marginTop="lg">
                Data from CoinGecko and DexScreener public APIs. Prices can
                change quickly. This is a lookup tool, not trading advice.
            </Text>
        </Spacing>
    );
}

export default App;
