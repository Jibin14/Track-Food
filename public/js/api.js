// Thin wrapper around fetch for the /api routes. Throws Error(message) with .status on failure.

const DB_DOWN = /buffering timed out|ECONNREFUSED|server selection|MongooseServerSelectionError|topology/i;

export async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            credentials: 'same-origin',
            headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
    } catch {
        const err = new Error('Cannot reach the server. Check that it is running and try again.');
        err.status = 0;
        throw err;
    }

    let data = null;
    try { data = await res.json(); } catch { /* non-JSON response */ }

    if (!res.ok) {
        let message = data?.message || `Request failed (${res.status})`;
        if (res.status >= 500 && DB_DOWN.test(message)) {
            message = 'The database is not reachable. Make sure MongoDB is running, then refresh.';
        }
        const err = new Error(message);
        err.status = res.status;
        throw err;
    }
    return data;
}

export const qs = (params) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : '';
};
