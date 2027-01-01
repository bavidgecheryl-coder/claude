import { datadogVitePlugin } from '@datadog/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { version } from './package.json';
import datadogAppConfig from './datadog-app.config.json';

const ddApiKey = process.env.DD_API_KEY || process.env.DATADOG_API_KEY;
const ddAppKey = process.env.DD_APP_KEY || process.env.DATADOG_APP_KEY;
const hasDatadogApiKeys = Boolean(ddApiKey && ddAppKey);

export default defineConfig({
    // Datadog serves the files of the app from the root of the app's own
    // origin, at any page path. Keep `base` at '/' so that built files load
    // from every path. A relative base fails after a reload on a deep path.
    base: '/',
    // Harnesses (CI, coding agents) often must serve on a port they were
    // assigned: exporting PORT (and optionally HOST, e.g. 0.0.0.0) makes
    // `npm run dev` bind exactly there — and fail rather than drift to
    // another port — while unset values keep Vite's own defaults.
    server: {
        host: process.env.HOST,
        port: process.env.PORT ? Number(process.env.PORT) : undefined,
        strictPort: Boolean(process.env.PORT),
    },
    build: {
        sourcemap: true,
    },
    plugins: [
        react(),
        datadogVitePlugin({
            logLevel: 'info',
            auth: {
                site:
                    process.env.DATADOG_SITE ||
                    process.env.DD_SITE ||
                    datadogAppConfig.datadogSite,
                apiKey: ddApiKey,
                appKey: ddAppKey,
            },
            // `@datadog/vite-plugin` reads `id` and `name` directly from
            // `datadog-app.config.json` (do NOT change `id` after creation).
            apps: {
                enable: true,
                tags: (datadogAppConfig as { tags?: string[] }).tags,
            },
            errorTracking: {
                enable: hasDatadogApiKeys,
                sourcemaps: {
                    minifiedPathPrefix: '/',
                    service: datadogAppConfig.name,
                    releaseVersion: version,
                },
            },
            metadata: {
                name: datadogAppConfig.name,
            },
            metrics: {
                enable: hasDatadogApiKeys,
            },
        }),
    ],
});
