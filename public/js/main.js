import { api } from './api.js';
import { store, on, setUser, refreshUser, loadMenu, cartCount } from './store.js';
import { html, setHTML, toast, setCurrency, emptyState, confirmDialog } from './ui.js';
import { initCart, closeCart, openCart } from './views/cart.js';
import { menuView } from './views/menu.js';
import { loginView, registerView } from './views/auth.js';
import { checkoutView } from './views/checkout.js';
import { ordersView, orderDetailView } from './views/orders.js';
import { trackerView } from './views/tracker.js';
import { profileView } from './views/profile.js';
import { adminView } from './views/admin.js';
import { deliveryView, deliveryHistoryView, deliveryEarningsView, deliveryOrderView } from './views/delivery.js';

// customer: pages for people ordering food. Delivery partners have their own app (views/delivery.js) and are sent there instead.
const routes = [
    { path: /^\/$/, view: menuView, nav: 'menu', customer: true },
    { path: /^\/login$/, view: loginView, guestOnly: true },
    { path: /^\/register$/, view: registerView, guestOnly: true },
    { path: /^\/checkout$/, view: checkoutView, auth: true, customer: true },
    { path: /^\/orders$/, view: ordersView, auth: true, nav: 'orders', customer: true },
    { path: /^\/orders\/([a-f0-9]{24})$/, view: orderDetailView, auth: true, nav: 'orders', customer: true },
    { path: /^\/tracker$/, view: trackerView, auth: true, nav: 'tracker', customer: true },
    { path: /^\/profile$/, view: profileView, auth: true },
    { path: /^\/admin$/, view: adminView, roles: ['admin'], nav: 'admin' },
    { path: /^\/deliveries$/, view: deliveryView, roles: ['delivery'], nav: 'd-home' },
    { path: /^\/deliveries\/history$/, view: deliveryHistoryView, roles: ['delivery'], nav: 'd-history' },
    { path: /^\/deliveries\/earnings$/, view: deliveryEarningsView, roles: ['delivery'], nav: 'd-earnings' },
    { path: /^\/deliveries\/([a-f0-9]{24})$/, view: deliveryOrderView, roles: ['delivery'], nav: 'd-history' },
];

const isRider = () => store.user?.role === 'delivery';
const homeHash = () => (isRider() ? '#/deliveries' : '#/');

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
    if (route?.customer && isRider()) {
        location.replace('#/deliveries');
        return;
    }
    currentNav = route?.nav || '';
    renderHeader();

    if (!route) {
        setHTML(viewEl, emptyState('🧭', 'Page not found', 'That page does not exist.',
            html`<a class="btn btn-primary" href="${homeHash()}">Back to home</a>`));
        return;
    }
    if ((route.auth || route.roles) && !store.user) {
        location.replace(`#/login?next=${encodeURIComponent(path)}`);
        return;
    }
    if (route.roles && !route.roles.includes(store.user.role)) {
        setHTML(viewEl, emptyState('🔒', route.roles.includes('admin') ? 'Admins only' : 'Delivery partners only', 'Your account does not have access to this page.',
            html`<a class="btn btn-primary" href="${homeHash()}">Back to home</a>`));
        return;
    }
    if (route.guestOnly && store.user) {
        location.replace(homeHash());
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
        // The role was changed while the page was open: reload it so the header and guard update
        if (err.status === 403 && route.roles) {
            const user = await refreshUser().catch(() => store.user);
            if (!route.roles.includes(user?.role)) { router(); return; }
        }
        if (container.isConnected) container.replaceChildren(errorView(err, router));
    }
}

// ---- Header ----------------------------------------------------------------
function renderHeader() {
    const user = store.user;
    const rider = isRider();
    // Delivery partners get the partner app: no menu, cart, orders or food tracker
    const links = rider
        ? [
            ['d-home', '#/deliveries', '🏠', 'Home'],
            ['d-history', '#/deliveries/history', '🧾', 'History'],
            ['d-earnings', '#/deliveries/earnings', '💰', 'Earnings'],
        ]
        : [
            ['menu', '#/', '🍲', 'Menu'],
            ['orders', '#/orders', '🧾', 'Orders'],
            ['tracker', '#/tracker', '📊', 'Tracker'],
        ];
    if (user?.role === 'admin') links.push(['admin', '#/admin', '🛠️', 'Admin']);

    document.body.classList.toggle('partner-mode', rider);
    document.getElementById('cartBtn').hidden = rider;
    const brand = document.querySelector('.brand');
    brand.href = homeHash();
    brand.querySelector('.brand-tag')?.remove();
    if (rider) brand.insertAdjacentHTML('beforeend', '<span class="brand-tag">Partner</span>');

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
                    ${rider
                        ? html`
                            <a href="#/profile">👤 Profile</a>
                            <a href="#/deliveries/earnings">💰 Earnings &amp; login hours</a>
                            <button type="button" data-logout>↩ Go offline &amp; log out</button>`
                        : html`
                            <a href="#/profile">👤 Profile &amp; goals</a>
                            <a href="#/orders">🧾 My orders</a>
                            <a href="#/tracker">📊 Food tracker</a>
                            <button type="button" data-logout>↩ Log out</button>`}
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
    if (isRider() && !(await confirmDialog("Log out? You'll go offline and your login hours stop.", { confirmText: 'Log out', danger: true }))) return;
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
