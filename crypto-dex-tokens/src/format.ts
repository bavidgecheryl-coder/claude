const usdCompact = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 2,
});

const usdFull = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
});

function asFiniteNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function formatUsd(value: unknown): string {
    const amount = asFiniteNumber(value);
    if (amount == null) {
        return '—';
    }
    const abs = Math.abs(amount);
    if (abs === 0) {
        return '$0.00';
    }
    if (abs < 0.000001) {
        return `$${amount.toExponential(2)}`;
    }
    if (abs < 0.01) {
        return `$${amount.toPrecision(4)}`;
    }
    if (abs < 1000) {
        return usdFull.format(amount);
    }
    return usdCompact.format(amount);
}

export function formatPercent(value: unknown): string {
    const amount = asFiniteNumber(value);
    if (amount == null) {
        return '—';
    }
    const sign = amount > 0 ? '+' : '';
    return `${sign}${amount.toFixed(2)}%`;
}

export function formatCount(value: unknown): string {
    const amount = asFiniteNumber(value);
    if (amount == null) {
        return '—';
    }
    return new Intl.NumberFormat('en-US', {
        notation: 'compact',
        maximumFractionDigits: 1,
    }).format(amount);
}

export function shortAddress(value: string): string {
    if (value.length <= 12) {
        return value;
    }
    return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function isHttpsUrl(value: string | null | undefined): value is string {
    if (!value) {
        return false;
    }
    try {
        return new URL(value).protocol === 'https:';
    } catch {
        return false;
    }
}
