# Backend Functions

Backend functions are Datadog-managed server-side functions. They do not ship to the browser.

## File and export conventions

- Backend files match `*.backend.ts`, `*.backend.js`, `*.backend.tsx`, or `*.backend.jsx`.
- Export named async functions from backend files.
- Frontend code imports backend functions like normal ES modules.
- The Datadog Vite plugin rewrites backend imports into proxy calls at build time.

## Runtime behavior

- `npm run dev` runs each backend-function call in its own fresh Node process, the way production does. Nothing in memory carries over between calls, and logs appear in the dev server's terminal.
- `npm run dev:verify` routes the same backend functions through the real cloud path instead — the same sandboxed environment a deployed app uses — as a pre-publish parity check. Use it before publishing if local behavior needs to be confirmed against production.
- Deployed apps call backend functions through the embedded Datadog runtime bridge.

## Backend helper library

Datadog provides `@datadog/apps-backend`, a library of tools to make backend function development easier. Check it out when working on backend functions.

## Security rules

- Keep privileged Datadog API calls, third-party calls, and secret-dependent work in backend functions.
- Never hardcode API keys, app keys, OAuth tokens, passwords, private keys, or third-party credentials.
- Frontend code should not call Datadog APIs or other privileged services directly.
- Validate frontend inputs before using them in backend function calls.
- These rules hold under `npm run dev` too: each call's process blocks subprocesses but not raw network access, so the generic HTTP action described below is the only sanctioned outbound path.

## Backend secrets

Read a secret only in backend code, for example `process.env.FOO_API_KEY`. Check for a missing value and report the variable name, not the value. Never log or return secrets, put them in `import.meta.env`, or ask the user to paste them into an AI conversation.

From the app directory, use `npx @datadog/apps-cli secrets add --name FOO_API_KEY` and have a human enter the value in the hidden terminal prompt. Use `secrets list` to see names and connection IDs, `secrets update --name FOO_API_KEY` to rotate the value, and `secrets attach --id <connection-uuid>` to reuse a Custom Credentials connection. In automation, pass the name of an existing environment variable with `--value-env`, never the secret itself as an argument. Ask before deleting a secret: `secrets delete --name FOO_API_KEY` changes the remote connection and refuses to remove its last secret. In a non-interactive session, `secrets delete --id <connection-uuid>` without `--name` deletes the entire remote connection without confirmation and affects every app that uses it. To detach a connection from this app without deleting it remotely, remove its ID from `customCredentialIds` in `datadog-app.config.json`.

- **Local:** Have the developer supply their own variable when starting the CLI, for example `FOO_API_KEY="$LOCAL_SERVICE_KEY" npx @datadog/apps-cli dev`. Run only trusted code and use a shell that contains only the credentials the app needs.
  Do not use a `VITE_` prefix or another prefix that your Vite config exposes to the browser.
- **Datadog:** `npm run dev:verify` and deployed functions use the Custom Credentials connections listed in `customCredentialIds` in `datadog-app.config.json`, not the local shell. Commit only the connection IDs. Rebuild and upload after changing the attachments. The run-as user must have access to the connections.

## External network requests

All external network requests must use the generic HTTP action from `@datadog/action-catalog/http/http` in a backend function. Never call `fetch` or use Node.js networking APIs to contact an external service directly, including from a backend function.

```ts
// src/getExternalData.backend.ts
import { request } from '@datadog/action-catalog/http/http';

export async function getExternalData() {
    return request({
        inputs: {
            verb: 'GET',
            url: 'https://api.example.com/data',
            responseParsing: 'json',
            errorOnStatus: ['400-599'],
        },
    });
}
```

A connection is not required. Omit `connectionId` by default. Include it only when an existing Datadog HTTP connection contains authentication the request needs. Most users will not have one because a human must create it in the Datadog UI and copy its ID into the app. When a suitable connection does exist, pass its ID as `connectionId` alongside `inputs`.

## Action Catalog

Prefer `@datadog/action-catalog` for supported Datadog, cloud, SaaS, and HTTP workflows. Check the installed package exports before generating imports; do not invent subpaths.

```ts
// src/listHosts.backend.ts
import {
    listHosts,
    type ListHostsResponse,
} from '@datadog/action-catalog/dd/hosts';

export async function getHosts(filter?: string): Promise<ListHostsResponse> {
    return listHosts({
        inputs: {
            filter: filter ?? '*',
            count: 10,
            include_hosts_metadata: true,
        },
    });
}
```

```tsx
// src/App.tsx
import { useQuery } from '@tanstack/react-query';

import { getHosts } from './listHosts.backend';

function HostCount() {
    const hostsQuery = useQuery({
        queryKey: ['hosts', '*'],
        queryFn: () => getHosts('*'),
    });

    if (hostsQuery.isLoading) {
        return <span>Loading hosts...</span>;
    }

    if (hostsQuery.isError) {
        return <span>Unable to load hosts.</span>;
    }

    return <span>{hostsQuery.data?.host_list?.length ?? 0}</span>;
}
```

Always wrap backend function proxies before passing them to React Query or
another framework callback. Do not use `queryFn: getHosts`: React Query calls
its callback with a context object containing an `AbortSignal`, and the
embedded app bridge cannot structured-clone that object for a backend
invocation. Pass only the cloneable arguments the backend function declares:

```tsx
// Correct
queryFn: () => getHosts('*'),

// Incorrect
queryFn: getHosts,
```

The generated app wraps React in `QueryClientProvider` in `src/main.tsx`. Prefer React Query for backend function calls that need loading, error, caching, retry, refetch, or deduplication behavior.

## Broader data workflows

- For choosing between DDSQL and Action Catalog, configuring Connections, or querying app datastores, read `docs/agents/data.md`.
- For triggering or polling a Workflow Automation workflow, read `docs/agents/workflow-automation.md`.
