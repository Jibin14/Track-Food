import { api } from './api.js';
import { store, on, setUser, refreshUser, loadMenu, cartCount } from './store.js';
import { html, setHTML, toast, setCurrency, emptyState } from './ui.js';
import { initCart, closeCart, openCart } from './views/cart.js';
import { menuView } from './views/menu.js';
import { loginView, registerView } from './views/auth.js';
import { checkoutView } from './views/checkout.js';
import { ordersView, orderDetailView } from './views/orders.js';
import { trackerView } from './views/tracker.js';
import { profileView } from './views/profile.js';
import { adminView } from './views/admin.js';

const routes = [
    { path: /^\/$/, view: menuView, nav: 'menu' },
    { path: /^\/login$/, view: loginView, guestOnly: true },
    { path: /^\/register$/, view: registerView, guestOnly: true },
    { path: /^\/checkout$/, view: checkoutView, auth: true },
    { path: /^\/orders$/, view: ordersView, auth: true, nav: 'orders' },
    { path: /^\/orders\/([a-f0-9]{24})$/, view: orderDetailView, auth: true, nav: 'orders' },
    { path: /^\/tracker$/, view: trackerView, auth: true, nav: 'tracker' },
    { path: /^\/profile$/, view: profileView, auth: true },
    { path: /^\/admin$/, view: adminView, admin: true, nav: 'admin' },
];

const viewEl = document.getElementById('view');
let cleanup = null;
let currentNav = '';

export const navigate = (hash) => {
    if (location.hash === hash) router();
    else location.hash = hash;
};

function errorView(err, retry) {
    const box = document.createElement('div');
    setHTML(box, emptyState('⚠️', 'Something went wrong', err.message || 'Please try again.',
        html`<button class="btn btn-primary" type="button" data-retry>Try again</button>`));
    box.querySelector('[data-retry]').addEventListener('click', retry);
    return box;
}

async function router() {
    const hash = location.hash.slice(1) || '/';
    const [path, query = ''] = hash.split('?');
    const params = new URLSearchParams(query);

    if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
    closeCart();

    const route = routes.find((r) => r.path.test(path));
    currentNav = route?.nav || '';
    renderHeader();

    if (!route) {
        setHTML(viewEl, emptyState('🧭', 'Page not found', 'That page does not exist.',
            html`<a class="btn btn-primary" href="#/">Back to the menu</a>`));
        return;
    }
    if ((route.auth || route.admin) && !store.user) {
        location.replace(`#/login?next=${encodeURIComponent(path)}`);
        return;
    }
    if (route.admin && store.user.role !== 'admin') {
        setHTML(viewEl, emptyState('🔒', 'Admins only', 'Your account does not have access to this page.',
            html`<a class="btn btn-primary" href="#/">Back to the menu</a>`));
        return;
    }
    if (route.guestOnly && store.user) {
        location.replace('#/');
        return;
    }

    // Each view renders into its own container; if the user navigates away
    // while it is loading, it renders into a detached element and is discarded.
    const container = document.createElement('div');
    container.className = 'view-enter';
    setHTML(container, html`<div class="loading"><span class="spinner" aria-hidden="true"></span>Loading…</div>`);
    viewEl.replaceChildren(container);
    window.scrollTo({ top: 0 });

    try {
        const result = await route.view(container, { match: path.match(route.path), params, navigate });
        if (container.isConnected) cleanup = typeof result === 'function' ? result : null;
        else if (typeof result === 'function') result();
    } catch (err) {
        if (err.status === 401) {
            setUser(null);
            toast('Your session has ended. Please log in again.', 'error');
            location.replace(`#/login?next=${encodeURIComponent(path)}`);
            return;
        }
        if (container.isConnected) container.replaceChildren(errorView(err, router));
    }
}

// ---- Header ----------------------------------------------------------------
function renderHeader() {
    const user = store.user;
    const links = [
        ['menu', '#/', '🍲', 'Menu'],
        ['orders', '#/orders', '🧾', 'Orders'],
        ['tracker', '#/tracker', '📊', 'Tracker'],
    ];
    if (user?.role === 'admin') links.push(['admin', '#/admin', '🛠️', 'Admin']);

    setHTML(document.getElementById('nav'), html`${links.map(([key, href, icon, label]) => html`
        <a href="${href}" class="nav-link ${currentNav === key ? 'active' : ''}" ${currentNav === key ? html`aria-current="page"` : ''}>
            <span class="nav-icon" aria-hidden="true">${icon}</span><span>${label}</span>
        </a>`)}`);

    const initial = (user?.name || '?').trim().charAt(0).toUpperCase();
    setHTML(document.getElementById('userArea'), user
        ? html`
            <details class="user-menu">
                <summary aria-label="Account menu"><span class="avatar">${initial}</span><span class="user-name">${user.name.split(' ')[0]}</span></summary>
                <div class="user-dropdown">
                    <div class="user-dropdown-head"><b>${user.name}</b><span>${user.email}</span></div>
                    <a href="#/profile">👤 Profile &amp; goals</a>
                    <a href="#/orders">🧾 My orders</a>
                    <a href="#/tracker">📊 Food tracker</a>
                    <button type="button" data-logout>↩ Log out</button>
                </div>
            </details>`
        : html`
            <a class="btn btn-ghost btn-sm" href="#/login">Log in</a>
            <a class="btn btn-primary btn-sm hide-xs" href="#/register">Sign up</a>`);

    renderCartCount();
}

function renderCartCount() {
    const n = cartCount();
    const badge = document.getElementById('cartCount');
    badge.textContent = n;
    badge.hidden = n === 0;
    document.getElementById('cartBtn').setAttribute('aria-label', `Open cart (${n} item${n === 1 ? '' : 's'})`);
}

document.getElementById('userArea').addEventListener('click', async (e) => {
    if (e.target.closest('a')) e.target.closest('details')?.removeAttribute('open');
    if (!e.target.closest('[data-logout]')) return;
    try {
        await api('/auth/logout', { method: 'POST' });
    } finally {
        setUser(null);
        toast('You are logged out. See you soon!');
        navigate('#/');
    }
});

// Close the account menu when clicking elsewhere
document.addEventListener('click', (e) => {
    const menu = document.querySelector('.user-menu[open]');
    if (menu && !menu.contains(e.target)) menu.removeAttribute('open');
});

document.getElementById('cartBtn').addEventListener('click', openCart);

on('user', renderHeader);
on('cart', () => {
    renderCartCount();
    const btn = document.getElementById('cartBtn');
    btn.classList.remove('bump');
    void btn.offsetWidth; // restart the animation
    btn.classList.add('bump');
});

// ---- Boot ------------------------------------------------------------------
async function boot() {
    try {
        const { config } = await api('/config');
        store.config = config;
        setCurrency(config.currency);
    } catch (err) {
        viewEl.replaceChildren(errorView(err, () => location.reload()));
        return;
    }

    initCart({ navigate });
    renderHeader();

    // The user and the menu load in parallel; the menu view retries on its own if the menu failed.
    await Promise.allSettled([refreshUser(), loadMenu()]);

    window.addEventListener('hashchange', router);
    router();
}

boot();
