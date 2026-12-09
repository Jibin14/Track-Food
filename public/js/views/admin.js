import { api, qs } from '../api.js';
import { store, loadMenu } from '../store.js';
import {
    html, setHTML, money, num, fmtDateTime, fmtTime, shortId, statusBadge, statusLabel, toast,
    confirmDialog, openModal, formValues, withBusy, emptyState, isSameDay, TAG_LABELS,
} from '../ui.js';

import { RANGES, END_REASONS, fmtDuration } from './delivery.js';

const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const ROLE_LABELS = { user: '👤 User', delivery: '🛵 Delivery partner', admin: '🛠️ Admin' };
const ROLE_BADGE = {
    user: html`<span class="badge badge-muted">User</span>`,
    delivery: html`<span class="badge status-out_for_delivery">🛵 Delivery</span>`,
    admin: html`<span class="badge badge-brand">🛠️ Admin</span>`,
};
// 12 characters without look-alikes (0/O, 1/l/I), easy to read out or type
const makePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint32Array(12));
    return [...bytes].map((b) => chars[b % chars.length]).join('');
};

const ROLE_CONFIRM = {
    user: 'They will be a regular customer with no extra access.',
    delivery: 'They will get a Deliveries page where they can accept, pick up and deliver orders, and see customer addresses and phone numbers for the orders they take.',
    admin: "They will be able to manage all orders, the menu and other people's roles.",
};

const POLL_MS = 20000;
const NEXT_LABEL = {
    preparing: '👩‍🍳 Start preparing',
    out_for_delivery: '🛵 Send out',
    delivered: '✅ Mark delivered',
    cancelled: 'Cancel',
};

export async function adminView(el) {
    const state = { tab: 'orders', status: 'active', orders: [], users: null, userSearch: '', userRole: 'all', hours: null, hoursRange: 'today', openRider: null };

    const loadUsers = async () => {
        const data = await api('/users');
        state.users = data.users;
        state.userTotals = { total: data.total, roles: data.roles };
        state.riders = data.users.filter((u) => u.role === 'delivery');
    };
    // Delivery partners, for the "assign rider" picker on each order
    const loadRiders = async () => {
        const { users } = await api(`/users${qs({ role: 'delivery' })}`);
        state.riders = users;
    };

    // Riders tab: every driver's login hours, deliveries and pay for the chosen period
    const loadHours = async () => {
        const [from, to] = RANGES[state.hoursRange].get(new Date());
        const data = await api(`/users/riders/hours?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`);
        state.hours = data.riders;
    };

    const loadOrders = async () => {
        const { orders } = await api(`/orders/admin/all${qs({ status: state.status === 'active' || state.status === 'all' ? '' : state.status })}`);
        state.orders = state.status === 'active'
            ? orders.filter((o) => ['placed', 'preparing', 'out_for_delivery'].includes(o.status))
            : orders;
        state.allForStats = state.status === 'active' || state.status === 'all' ? orders : state.allForStats;
    };

    await Promise.all([loadOrders(), loadMenu(), loadRiders()]);

    const ACTIVE = ['placed', 'preparing', 'out_for_delivery'];
    const riderLine = (o) => {
        const p = o.deliveryPartner;
        if (!ACTIVE.includes(o.status)) {
            return p ? html`<div>🛵 ${o.status === 'delivered' ? 'Delivered by' : 'Rider:'} <b>${p.name}</b></div>` : '';
        }
        // The current rider stays in the list even if they are no longer a delivery partner
        const riders = p && !state.riders.some((r) => r._id === p._id) ? [...state.riders, p] : state.riders;
        return html`
            <label class="rider-pick">
                <span>🛵 Rider</span>
                <select data-action="assign" data-id="${o._id}" aria-label="Delivery partner for ${shortId(o._id)}">
                    <option value="" ${p ? '' : 'selected'}>${state.riders.length ? 'Not assigned' : 'No delivery partners yet'}</option>
                    ${riders.map((r) => html`<option value="${r._id}" ${p && p._id === r._id ? 'selected' : ''}>${r.name}</option>`)}
                </select>
            </label>`;
    };

    const stats = () => {
        const all = state.allForStats || [];
        const today = all.filter((o) => isSameDay(new Date(o.createdAt), new Date()));
        const revenue = today.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
        const active = all.filter((o) => ['placed', 'preparing', 'out_for_delivery'].includes(o.status)).length;
        const waiting = all.filter((o) => o.status === 'placed').length;
        return html`
            <div class="kpis">
                <div class="kpi card"><span>Waiting to start</span><b>${waiting}</b></div>
                <div class="kpi card"><span>Active orders</span><b>${active}</b></div>
                <div class="kpi card"><span>Orders today</span><b>${today.length}</b></div>
                <div class="kpi card"><span>Revenue today</span><b>${money(revenue)}</b></div>
            </div>`;
    };

    const ordersPanel = () => html`
        <div class="chips" role="group" aria-label="Filter orders by status">
            ${['active', 'all', ...store.config.orderStatuses].map((s) => html`
                <button type="button" class="chip ${state.status === s ? 'active' : ''}" data-status="${s}" aria-pressed="${state.status === s}">
                    ${s === 'active' ? 'Active' : s === 'all' ? 'All' : statusLabel(s)}
                </button>`)}
        </div>
        ${state.orders.length === 0
            ? emptyState('🧘', 'Nothing here', state.status === 'active' ? 'No orders need attention right now.' : 'No orders with this status.')
            : html`<div class="admin-orders">${state.orders.map((o) => html`
                <article class="card admin-order status-border-${o.status}">
                    <div class="admin-order-head">
                        <div><b>${shortId(o._id)}</b> ${statusBadge(o.status)}</div>
                        <span class="muted small">${fmtDateTime(o.createdAt)}</span>
                    </div>
                    <div class="admin-order-body">
                        <ul class="plain">${o.items.map((i) => html`<li><b>${i.quantity}×</b> ${i.emoji || ''} ${i.name}</li>`)}</ul>
                        <div class="admin-order-meta small">
                            <div>👤 ${o.user?.name || 'Deleted user'} <span class="muted">${o.user?.email || ''}</span></div>
                            <div>📍 ${o.deliveryAddress.line1}, ${o.deliveryAddress.city} ${o.deliveryAddress.pincode}</div>
                            <div>📞 ${o.phone}</div>
                            ${riderLine(o)}
                            ${o.notes ? html`<div class="note">“${o.notes}”</div>` : ''}
                        </div>
                    </div>
                    <div class="admin-order-foot">
                        <b>${money(o.total)}</b> <span class="muted small">${o.paymentMethod === 'cod' ? 'Cash on delivery' : o.paymentMethod}</span>
                        <div class="admin-order-actions">
                            ${(store.config.statusTransitions[o.status] || []).map((next) => html`
                                <button type="button" class="btn btn-sm ${next === 'cancelled' ? 'btn-danger-ghost' : 'btn-primary'}"
                                    data-action="status" data-id="${o._id}" data-next="${next}">${NEXT_LABEL[next] || statusLabel(next)}</button>`)}
                        </div>
                    </div>
                </article>`)}</div>`}`;

    const menuPanel = () => html`
        <div class="panel-head">
            <p class="muted">${store.menu.length} items · ${store.menu.filter((i) => !i.available).length} sold out</p>
            <button class="btn btn-primary" type="button" data-action="new-item">+ Add menu item</button>
        </div>
        <div class="card table-wrap">
            <table class="table">
                <thead><tr><th>Item</th><th>Category</th><th class="num">Price</th><th class="num">kcal</th><th>Available</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                    ${store.menu.map((i) => html`
                        <tr class="${i.available ? '' : 'row-muted'}">
                            <td><span class="table-emoji" aria-hidden="true">${i.emoji}</span> <b>${i.name}</b>${i.popular ? html` <span class="badge badge-brand">Popular</span>` : ''}</td>
                            <td>${i.category}</td>
                            <td class="num">${money(i.price)}</td>
                            <td class="num">${num(i.calories)}</td>
                            <td>
                                <label class="switch">
                                    <input type="checkbox" data-action="toggle" data-id="${i._id}" ${i.available ? 'checked' : ''} aria-label="${i.name} available">
                                    <span></span>
                                </label>
                            </td>
                            <td class="row-actions">
                                <button class="btn btn-ghost btn-sm" type="button" data-action="edit-item" data-id="${i._id}">Edit</button>
                                <button class="icon-btn" type="button" data-action="delete-item" data-id="${i._id}" aria-label="Delete ${i.name}">🗑</button>
                            </td>
                        </tr>`)}
                </tbody>
            </table>
        </div>`;

    const filteredUsers = () => {
        const q = state.userSearch.trim().toLowerCase();
        return (state.users || []).filter((u) =>
            (state.userRole === 'all' || u.role === state.userRole) &&
            (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
    };

    const usersTable = () => {
        const list = filteredUsers();
        if (list.length === 0) return emptyState('🔍', 'No matching accounts', 'Try a different name or email.');
        return html`
            <div class="card table-wrap">
                <table class="table users-table">
                    <thead><tr><th>Account</th><th>Role</th><th>Joined</th><th class="num">Orders</th><th class="num">Spent</th><th><span class="sr-only">Actions</span></th></tr></thead>
                    <tbody>
                        ${list.map((u) => html`
                            <tr>
                                <td>
                                    <div class="user-cell">
                                        <span class="avatar ${u.role === 'admin' ? 'avatar-admin' : ''}" aria-hidden="true">${(u.name || '?').trim().charAt(0).toUpperCase()}</span>
                                        <div><b>${u.name}</b>${u.isSelf ? html` <span class="badge badge-muted">You</span>` : ''}<span class="block muted small">${u.email}</span></div>
                                    </div>
                                </td>
                                <td>
                                    ${ROLE_BADGE[u.role] || ROLE_BADGE.user}
                                    ${u.deliveries ? html`<span class="block muted small">${num(u.deliveries.delivered)} delivered${u.deliveries.active ? ` · ${u.deliveries.active} active` : ''}</span>` : ''}
                                    ${u.role === 'delivery' ? html`<span class="block small ${u.onlineSince ? 'ok' : 'muted'}">${u.onlineSince ? `● Online since ${fmtTime(u.onlineSince)}` : '○ Offline'}</span>` : ''}
                                </td>
                                <td>${fmtDate(u.createdAt)}</td>
                                <td class="num">${num(u.orders)}</td>
                                <td class="num">${money(u.spent)}</td>
                                <td class="row-actions">
                                    ${u.isSelf
                                        ? html`<span class="muted small" title="Another admin has to change your role">Can't change own role</span>`
                                        : html`
                                            <select class="role-select" data-action="set-role" data-id="${u._id}" aria-label="Role for ${u.name}">
                                                ${Object.entries(ROLE_LABELS).map(([r, label]) => html`<option value="${r}" ${u.role === r ? 'selected' : ''}>${label}</option>`)}
                                            </select>`}
                                </td>
                            </tr>`)}
                    </tbody>
                </table>
            </div>`;
    };

    const usersPanel = () => {
        if (!state.users) return html`<div class="loading small"><span class="spinner" aria-hidden="true"></span>Loading accounts…</div>`;
        const t = state.userTotals;
        return html`
            <div class="panel-head users-head">
                <button class="btn btn-primary" type="button" data-action="new-user">+ Add user</button>
                <label class="search">
                    <span aria-hidden="true">🔎</span>
                    <span class="sr-only">Search accounts</span>
                    <input type="search" data-role="user-search" placeholder="Search by name or email" value="${state.userSearch}" autocomplete="off">
                </label>
                <div class="chips" role="group" aria-label="Filter accounts by role">
                    ${[['all', `All (${t.total})`], ['admin', `Admins (${t.roles.admin})`], ['delivery', `Delivery (${t.roles.delivery})`], ['user', `Users (${t.roles.user})`]].map(([key, label]) => html`
                        <button type="button" class="chip ${state.userRole === key ? 'active' : ''}" data-user-role="${key}" aria-pressed="${state.userRole === key}">${label}</button>`)}
                </div>
            </div>
            <p class="muted small users-note"><b>Delivery partners</b> get a Deliveries page to accept, pick up and deliver orders. <b>Admins</b> manage orders, the menu and roles. Nobody can change their own role, and there is always at least one admin.</p>
            <div data-role="users-table">${usersTable()}</div>`;
    };

    const ridersPanel = () => {
        if (!state.hours) return html`<div class="loading small"><span class="spinner" aria-hidden="true"></span>Loading riders…</div>`;
        const label = RANGES[state.hoursRange].label.toLowerCase();
        const riders = [...state.hours].sort((a, b) => (b.onlineSince ? 1 : 0) - (a.onlineSince ? 1 : 0) || b.loginMs - a.loginMs || a.name.localeCompare(b.name));
        const sum = (k) => riders.reduce((s, r) => s + r[k], 0);
        const chips = html`
            <div class="chips" role="group" aria-label="Period">
                ${['today', 'yesterday', 'week', 'lastweek', 'month'].map((k) => html`
                    <button type="button" class="chip ${state.hoursRange === k ? 'active' : ''}" data-hours-range="${k}" aria-pressed="${String(state.hoursRange === k)}">${RANGES[k].label}</button>`)}
            </div>`;
        if (!riders.length) {
            return html`${chips}${emptyState('🛵', 'No delivery partners yet', 'Add one in the Users tab with the Delivery partner role.',
                html`<button class="btn btn-primary" type="button" data-tab="users">Go to Users</button>`)}`;
        }
        const sessionsRow = (r) => html`
            <tr class="sub-row"><td colspan="9">
                ${r.sessions.length ? html`
                    <table class="table table-sub">
                        <thead><tr><th>Date</th><th>Logged in</th><th>Logged out</th><th>Duration</th><th class="num">Orders</th><th>Ended by</th></tr></thead>
                        <tbody>${r.sessions.map((s) => html`
                            <tr>
                                <td>${fmtDate(s.startedAt)}</td>
                                <td>${fmtTime(s.startedAt)}</td>
                                <td>${s.isOpen ? html`<span class="ok">● Online now</span>` : fmtTime(s.endedAt)}</td>
                                <td>${fmtDuration(s.ms)}</td>
                                <td class="num">${num(s.deliveries)}</td>
                                <td class="muted small">${s.isOpen ? '–' : END_REASONS[s.endReason] || '–'}</td>
                            </tr>`)}
                        </tbody>
                    </table>`
                : html`<p class="muted small">No login sessions ${label}.</p>`}
            </td></tr>`;
        return html`
            <div class="panel-head">${chips}</div>
            <div class="kpis">
                <div class="kpi card"><span>🟢 Online now</span><b>${num(riders.filter((r) => r.onlineSince).length)} <small class="muted">of ${num(riders.length)}</small></b></div>
                <div class="kpi card"><span>⏱️ Login hours</span><b>${fmtDuration(sum('loginMs'))}</b></div>
                <div class="kpi card"><span>📦 Deliveries</span><b>${num(sum('deliveries'))}</b></div>
                <div class="kpi card"><span>💰 Rider pay</span><b>${money(sum('earnings'))}</b></div>
            </div>
            <div class="card table-wrap">
                <table class="table riders-table">
                    <thead><tr><th>Rider</th><th>Status</th><th>First login</th><th>Last logout</th><th>Login hours</th><th class="num">Deliveries</th><th class="num">Pay</th><th class="num">Cash collected</th><th><span class="sr-only">Sessions</span></th></tr></thead>
                    <tbody>${riders.map((r) => {
                        const open = state.openRider === String(r._id);
                        return html`
                            <tr class="rider-row ${open ? 'open' : ''}" data-rider="${r._id}">
                                <td>
                                    <div class="user-cell">
                                        <span class="avatar" aria-hidden="true">${(r.name || '?').trim().charAt(0).toUpperCase()}</span>
                                        <div><b>${r.name}</b><span class="block muted small">${r.phone || r.email}</span></div>
                                    </div>
                                </td>
                                <td>
                                    <span class="block small ${r.onlineSince ? 'ok' : 'muted'}">${r.onlineSince ? `● Online since ${fmtTime(r.onlineSince)}` : '○ Offline'}</span>
                                    ${r.activeOrders ? html`<span class="block muted small">${r.activeOrders} active order${r.activeOrders === 1 ? '' : 's'}</span>` : ''}
                                </td>
                                <td>${r.firstLoginAt ? fmtDateTime(r.firstLoginAt) : '–'}</td>
                                <td>${r.onlineSince && state.hoursRange !== 'yesterday' && state.hoursRange !== 'lastweek' ? html`<span class="ok">Online now</span>` : r.lastLogoutAt ? fmtDateTime(r.lastLogoutAt) : '–'}</td>
                                <td><b>${fmtDuration(r.loginMs)}</b></td>
                                <td class="num">${num(r.deliveries)}</td>
                                <td class="num ok">${money(r.earnings)}</td>
                                <td class="num">${money(r.cash)}</td>
                                <td class="row-actions">
                                    <button type="button" class="btn btn-ghost btn-sm" data-action="rider-sessions" data-id="${r._id}" aria-expanded="${String(open)}">
                                        ${num(r.sessions.length)} session${r.sessions.length === 1 ? '' : 's'} ${open ? '▴' : '▾'}
                                    </button>
                                </td>
                            </tr>
                            ${open ? sessionsRow(r) : ''}`;
                    })}</tbody>
                </table>
            </div>
            <p class="muted small users-note">Login hours count while a rider is online: from logging in (or tapping Go online) until going offline or logging out. A session ends by itself after 2 hours without activity. Pay is per delivered order; cash is what riders collected from customers and should hand in.</p>`;
    };

    const render = () => {
        setHTML(el, html`
            <div class="page-head page-head-row">
                <div><h1>Admin</h1><p class="muted">Run the kitchen: move orders along, manage the menu and your team.</p></div>
                <span class="muted small live"><span class="pulse" aria-hidden="true"></span> Orders refresh automatically</span>
            </div>
            ${stats()}
            <div class="tabs" role="tablist">
                <button type="button" role="tab" class="tab ${state.tab === 'orders' ? 'active' : ''}" data-tab="orders" aria-selected="${state.tab === 'orders'}">🧾 Orders</button>
                <button type="button" role="tab" class="tab ${state.tab === 'menu' ? 'active' : ''}" data-tab="menu" aria-selected="${state.tab === 'menu'}">🍲 Menu</button>
                <button type="button" role="tab" class="tab ${state.tab === 'riders' ? 'active' : ''}" data-tab="riders" aria-selected="${state.tab === 'riders'}">🛵 Riders</button>
                <button type="button" role="tab" class="tab ${state.tab === 'users' ? 'active' : ''}" data-tab="users" aria-selected="${state.tab === 'users'}">👥 Users</button>
            </div>
            <div class="tab-panel">${state.tab === 'orders' ? ordersPanel() : state.tab === 'menu' ? menuPanel() : state.tab === 'riders' ? ridersPanel() : usersPanel()}</div>`);
    };

    // Admin creates an account for someone else and picks its role
    const userForm = () => {
        openModal({
            title: 'Add a user',
            body: html`
                <form class="form" data-role="user-form" novalidate>
                    <label>Full name<input name="name" maxlength="50" required autocomplete="off"></label>
                    <label>Email<input type="email" name="email" required autocomplete="off"></label>
                    <label>Role
                        <select name="role">
                            ${Object.entries(ROLE_LABELS).map(([r, label]) => html`<option value="${r}" ${r === 'user' ? 'selected' : ''}>${label}</option>`)}
                        </select>
                        <span class="hint" data-role="role-hint">${ROLE_CONFIRM.user}</span>
                    </label>
                    <label><span>Phone <span class="muted" data-role="phone-opt">(optional)</span></span>
                        <input type="tel" name="phone" placeholder="+91 98765 43210" autocomplete="off">
                    </label>
                    <label>Starting password
                        <span class="pw-row">
                            <input type="text" name="password" minlength="8" required value="${makePassword()}" autocomplete="off" spellcheck="false">
                            <button class="btn btn-ghost btn-sm" type="button" data-role="regen">↻ New</button>
                        </span>
                        <span class="hint">You'll see it once after saving. Pass it on to them; they can change it under Profile.</span>
                    </label>
                    <div class="form-actions">
                        <button class="btn btn-ghost" type="button" data-close>Cancel</button>
                        <button class="btn btn-primary" type="submit">Add user</button>
                    </div>
                </form>`,
            onMount: (modal, close) => {
                const form = modal.querySelector('form');
                const roleSel = form.querySelector('[name="role"]');
                roleSel.addEventListener('change', () => {
                    form.querySelector('[data-role="role-hint"]').textContent = ROLE_CONFIRM[roleSel.value];
                    form.querySelector('[data-role="phone-opt"]').textContent = roleSel.value === 'delivery' ? '(required for delivery partners)' : '(optional)';
                });
                form.querySelector('[data-role="regen"]').addEventListener('click', () => {
                    form.querySelector('[name="password"]').value = makePassword();
                });
                form.addEventListener('submit', (e) => {
                    e.preventDefault();
                    const d = formValues(form);
                    if (!d.name.trim()) return toast('Please enter a name', 'error');
                    if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) return toast('Please enter a valid email', 'error');
                    if (d.password.length < 8) return toast('The password must be at least 8 characters', 'error');
                    if (d.role === 'delivery' && !d.phone.trim()) return toast('Add a phone number so customers can call the rider', 'error');
                    withBusy(form.querySelector('[type="submit"]'), async () => {
                        const { user, message } = await api('/users', {
                            method: 'POST',
                            body: { name: d.name.trim(), email: d.email.trim(), password: d.password, role: d.role, phone: d.phone.trim() },
                        });
                        close();
                        toast(message, 'success');
                        showCredentials(user, d.password);
                        await loadUsers();
                        if (el.isConnected) render();
                    });
                });
            },
        });
    };

    // Shown once, right after creating an account
    const showCredentials = (user, password) => {
        const text = `TrackFood login\nSite: ${location.origin}\nEmail: ${user.email}\nPassword: ${password}`;
        openModal({
            title: 'Account created',
            body: html`
                <p><b>${user.name}</b> can log in now as ${ROLE_BADGE[user.role]}.</p>
                <div class="credentials">
                    <div><span class="muted small">Email</span><b>${user.email}</b></div>
                    <div><span class="muted small">Password</span><b class="mono">${password}</b></div>
                </div>
                <p class="muted small">This password won't be shown again. Send it to them privately.</p>
                <div class="form-actions">
                    <button class="btn btn-ghost" type="button" data-role="copy">📋 Copy login details</button>
                    <button class="btn btn-primary" type="button" data-close>Done</button>
                </div>`,
            onMount: (modal) => {
                modal.querySelector('[data-role="copy"]').addEventListener('click', async () => {
                    try { await navigator.clipboard.writeText(text); toast('Copied', 'success'); } catch { toast('Copy failed, please select the text instead', 'error'); }
                });
            },
        });
    };

    const itemForm = (item) => {
        const v = item || { name: '', description: '', category: store.config.categories[0], price: '', emoji: '🍽️', tags: [], calories: '', protein: '', carbs: '', fat: '', available: true, popular: false };
        openModal({
            title: item ? `Edit ${item.name}` : 'New menu item',
            size: 'modal-lg',
            body: html`
                <form class="form" data-role="item-form" novalidate>
                    <div class="form-row">
                        <label class="grow">Name<input name="name" maxlength="80" required value="${v.name}"></label>
                        <label class="narrow">Emoji<input name="emoji" maxlength="8" value="${v.emoji}"></label>
                    </div>
                    <label>Description<textarea name="description" maxlength="300" rows="2">${v.description}</textarea></label>
                    <div class="form-row">
                        <label>Category
                            <select name="category">${store.config.categories.map((c) => html`<option ${c === v.category ? 'selected' : ''}>${c}</option>`)}</select>
                        </label>
                        <label>Price (${store.config.currency})<input type="number" name="price" min="0" step="1" required value="${v.price}"></label>
                    </div>
                    <div class="form-row four">
                        <label>Calories<input type="number" name="calories" min="0" required value="${v.calories}"></label>
                        <label>Protein (g)<input type="number" name="protein" min="0" step="0.1" value="${v.protein}"></label>
                        <label>Carbs (g)<input type="number" name="carbs" min="0" step="0.1" value="${v.carbs}"></label>
                        <label>Fat (g)<input type="number" name="fat" min="0" step="0.1" value="${v.fat}"></label>
                    </div>
                    <fieldset class="tag-picks">
                        <legend>Tags</legend>
                        ${store.config.tags.map((t) => html`<label class="check"><input type="checkbox" name="tag" value="${t}" ${v.tags.includes(t) ? 'checked' : ''}> ${TAG_LABELS[t] || t}</label>`)}
                    </fieldset>
                    <div class="form-row">
                        <label class="check"><input type="checkbox" name="available" ${v.available ? 'checked' : ''}> Available to order</label>
                        <label class="check"><input type="checkbox" name="popular" ${v.popular ? 'checked' : ''}> Mark as popular</label>
                    </div>
                    <div class="form-actions">
                        <button class="btn btn-ghost" type="button" data-close>Cancel</button>
                        <button class="btn btn-primary" type="submit">${item ? 'Save changes' : 'Add item'}</button>
                    </div>
                </form>`,
            onMount: (modal, close) => {
                const form = modal.querySelector('form');
                form.addEventListener('submit', (e) => {
                    e.preventDefault();
                    const d = formValues(form);
                    if (!d.name.trim()) return toast('Please enter a name', 'error');
                    if (d.price === '' || d.calories === '') return toast('Price and calories are required', 'error');
                    const body = {
                        name: d.name.trim(),
                        emoji: d.emoji.trim() || '🍽️',
                        description: d.description,
                        category: d.category,
                        price: Number(d.price),
                        calories: Number(d.calories),
                        protein: Number(d.protein || 0),
                        carbs: Number(d.carbs || 0),
                        fat: Number(d.fat || 0),
                        tags: [...form.querySelectorAll('[name="tag"]:checked')].map((c) => c.value),
                        available: form.querySelector('[name="available"]').checked,
                        popular: form.querySelector('[name="popular"]').checked,
                    };
                    withBusy(form.querySelector('[type="submit"]'), async () => {
                        if (item) await api(`/menu/${item._id}`, { method: 'PATCH', body });
                        else await api('/menu', { method: 'POST', body });
                        await loadMenu();
                        close();
                        toast(item ? 'Menu item updated' : 'Menu item added', 'success');
                        if (el.isConnected) render();
                    });
                });
            },
        });
    };

    el.addEventListener('click', async (e) => {
        const tab = e.target.closest('[data-tab]');
        if (tab) {
            state.tab = tab.dataset.tab;
            render();
            // Fetch accounts fresh every time the tab is opened
            if (state.tab === 'users') {
                await withBusy(null, async () => { await loadUsers(); if (el.isConnected && state.tab === 'users') render(); });
            }
            if (state.tab === 'riders') {
                await withBusy(null, async () => { await loadHours(); if (el.isConnected && state.tab === 'riders') render(); });
            }
            return;
        }

        const hoursChip = e.target.closest('[data-hours-range]');
        if (hoursChip) {
            state.hoursRange = hoursChip.dataset.hoursRange;
            state.openRider = null;
            render();
            await withBusy(null, async () => { await loadHours(); if (el.isConnected) render(); });
            return;
        }

        // Riders tab: click a rider (or the sessions button) to show / hide their login sessions
        const riderRow = e.target.closest('[data-action="rider-sessions"]') || (!e.target.closest('a, button') && e.target.closest('tr[data-rider]'));
        if (riderRow) {
            const id = riderRow.dataset.id || riderRow.dataset.rider;
            state.openRider = state.openRider === id ? null : id;
            render();
            return;
        }

        const roleChip = e.target.closest('[data-user-role]');
        if (roleChip) { state.userRole = roleChip.dataset.userRole; render(); return; }

        const status = e.target.closest('[data-status]');
        if (status) {
            state.status = status.dataset.status;
            await withBusy(null, async () => { await loadOrders(); render(); });
            return;
        }

        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'toggle') return;
        const { action, id, next } = btn.dataset;

        if (action === 'status') {
            if (next === 'cancelled' && !(await confirmDialog('Cancel this order for the customer?', { confirmText: 'Cancel order', danger: true }))) return;
            await withBusy(btn, async () => {
                await api(`/orders/${id}/status`, { method: 'PATCH', body: { status: next } });
                toast(`${shortId(id)} → ${statusLabel(next)}`, 'success');
                await loadOrders();
                render();
            });
        }
        if (action === 'new-user') userForm();
        if (action === 'new-item') itemForm(null);
        if (action === 'edit-item') itemForm(store.menu.find((i) => i._id === id));
        if (action === 'delete-item') {
            const item = store.menu.find((i) => i._id === id);
            if (!(await confirmDialog(`Delete “${item?.name}” from the menu? Past orders keep their copy.`, { confirmText: 'Delete', danger: true }))) return;
            await withBusy(null, async () => {
                await api(`/menu/${id}`, { method: 'DELETE' });
                await loadMenu();
                toast('Menu item deleted');
                render();
            });
        }
    });

    el.addEventListener('input', (e) => {
        if (!e.target.matches('[data-role="user-search"]')) return;
        state.userSearch = e.target.value;
        const box = el.querySelector('[data-role="users-table"]');
        if (box) setHTML(box, usersTable());
    });

    el.addEventListener('change', async (e) => {
        // Users tab: change someone's role
        const roleSel = e.target.closest('[data-action="set-role"]');
        if (roleSel) {
            const u = state.users.find((x) => x._id === roleSel.dataset.id);
            const role = roleSel.value;
            const ok = await confirmDialog(
                `Change ${u.name} (${u.email}) from ${ROLE_LABELS[u.role]} to ${ROLE_LABELS[role]}? ${ROLE_CONFIRM[role]}`,
                { confirmText: 'Change role', danger: u.role === 'admin' });
            if (!ok) { roleSel.value = u.role; return; }
            roleSel.disabled = true;
            await withBusy(null, async () => {
                const { message } = await api(`/users/${u._id}/role`, { method: 'PATCH', body: { role } });
                toast(message, 'success');
            });
            // Reload either way so the list shows what the server has
            await withBusy(null, loadUsers);
            if (el.isConnected) render();
            return;
        }

        // Orders tab: assign / change / remove the rider
        const assign = e.target.closest('[data-action="assign"]');
        if (assign) {
            assign.disabled = true;
            await withBusy(null, async () => {
                const { order } = await api(`/orders/${assign.dataset.id}/assign`, { method: 'PATCH', body: { partner: assign.value || null } });
                toast(order.deliveryPartner ? `${shortId(order._id)} → ${order.deliveryPartner.name}` : `${shortId(order._id)} has no rider now`, 'success');
            });
            await withBusy(null, loadOrders);
            if (el.isConnected) render();
            return;
        }

        const toggle = e.target.closest('[data-action="toggle"]');
        if (!toggle) return;
        toggle.disabled = true;
        await withBusy(null, async () => {
            await api(`/menu/${toggle.dataset.id}`, { method: 'PATCH', body: { available: toggle.checked } });
            await loadMenu();
            toast(toggle.checked ? 'Back on the menu' : 'Marked as sold out', 'success');
        });
        if (el.isConnected) render();
    });

    render();

    const timer = setInterval(async () => {
        // Don't redraw under an open dialog, on other tabs, or while a rider picker is open
        if (document.hidden || document.querySelector('.modal-wrap')) return;
        // Riders tab: keep login hours and who is online up to date
        if (state.tab === 'riders') {
            try { await loadHours(); if (el.isConnected && state.tab === 'riders') render(); } catch { /* next tick */ }
            return;
        }
        if (state.tab !== 'orders') return;
        if (el.contains(document.activeElement) && document.activeElement.matches('select')) return;
        try { await Promise.all([loadOrders(), loadRiders()]); if (el.isConnected) render(); } catch { /* next tick */ }
    }, POLL_MS);
    return () => clearInterval(timer);
}
