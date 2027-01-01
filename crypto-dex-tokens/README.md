# Crypto DEX Tokens

A Datadog App for browsing free crypto market data and DEX token pairs. It uses CoinGecko and DexScreener public APIs, so no API keys are required.

## Features

- Top crypto markets and search by name or symbol
- DEX pair search by token name, symbol, or contract address
- Trending boosted DEX tokens and newly profiled tokens
- Chain filters, pair details, and shareable URL state

## Getting Started

```bash
npm install --ignore-scripts
npm run dev
```

## Build & Upload

```bash
npm run build
npm run upload
```

Market data comes from the free CoinGecko and DexScreener APIs. Those sources can rate-limit requests, and prices can move quickly. This app is for lookup only.
