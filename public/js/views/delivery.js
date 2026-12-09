// The delivery partner app: what riders see instead of the menu, cart, orders and tracker.
//   #/deliveries            Home: online / offline, today's earnings and login hours, current orders, new requests
//   #/deliveries/history    Delivered orders, by day
//   #/deliveries/earnings   Earnings and login hours (sessions), by day
//   #/deliveries/:id        Full details of one order
import { api } from '../api.js';
import { store } from '../store.js';
import {
    html, setHTML, money, num, fmtTime, fmtDay, fmtDateTime, shortId, statusBadge, toast, confirmDialog, withBusy, emptyState,
    startOfDay, addDays,
} from '../ui.js';

const POLL_MS = 15000;
const TICK_MS = 30000;
const KITCHEN = 'TrackFood kitchen';

// ---- Helpers -----------------------------------------------------------------
const mapsUrl = (a) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.line1}, ${a.city} ${a.pincode}`)}`;
const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

export const fmtDuration = (ms) => {
    const m = Math.max(0, Math.floor(ms / 60000));
    const h = Math.floor(m / 60);
    return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};
const minutesBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)) : null);
const ago = (d) => {
    const m = minutesBetween(d, new Date());
    if (m < 1) return 'just now';
    return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
};
const itemsLine = (items) => items.map((i) => `${i.quantity}× ${i.name}`).join(', ');
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };
const startOfWeek = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // weeks start on Monday

// Milliseconds of a shift inside [from, to)
const overlapMs = (s, from, to) => {
    const start = Math.max(new Date(s.startedAt).getTime(), from.getTime());
    const end = Math.min(s.endedAt ? new Date(s.endedAt).getTime() : Date.now(), to.getTime());
    return Math.max(0, end - start);
};

export const RANGES = {
    today: { label: 'Today', get: (n) => [startOfDay(n), addDays(startOfDay(n), 1)] },
    yesterday: { label: 'Yesterday', get: (n) => [addDays(startOfDay(n), -1), startOfDay(n)] },
    week: { label: 'This week', get: (n) => [startOfWeek(n), addDays(startOfWeek(n), 7)] },
    lastweek: { label: 'Last week', get: (n) => [addDays(startOfWeek(n), -7), startOfWeek(n)] },
    month: { label: 'This month', get: (n) => [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)] },
};
const rangeChips = (keys, current) => html`
    <div class="chips" role="group" aria-label="Period">
        ${keys.map((k) => html`<button type="button" class="chip ${k === current ? 'active' : ''}" data-range="${k}" aria-pressed="${String(k === current)}">${RANGES[k].label}</button>`)}
    </div>`;

const loadActivity = (from, to) =>
    api(`/delivery/activity?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`);

export const END_REASONS = { offline: 'Went offline', logout: 'Logged out', timeout: 'Inactive', role_changed: 'Role changed' };

const payText = () => {
    const p = store.config?.riderPay;
    if (!p) return '';
    return `You earn ${money(p.base)} per delivered order${p.shareOfDeliveryFee ? ` + ${Math.round(p.shareOfDeliveryFee * 100)}% of the delivery fee` : ''}.`;
};

// Pick up / deliver / hand back / accept, shared by the home and details pages
async function runAction(btn, id, action, order) {
    if (action === 'deliver') {
        const cash = order?.paymentMethod === 'cod' ? ` and collected ${money(order.total)} in cash` : '';
        if (!(await confirmDialog(`Confirm you handed ${shortId(id)} to the customer${cash}.`, { confirmText: 'Mark delivered' }))) return false;
    }
    if (action === 'release'
        && !(await confirmDialog(`Hand ${shortId(id)} back? Another rider will be able to take it.`, { confirmText: 'Hand back', danger: true }))) return false;

    let ok = false;
    await withBusy(btn, async () => {
        const res = await api(`/delivery/orders/${id}/${action}`, { method: 'POST' });
        toast(action === 'deliver' ? `🎉 Delivered! You earned ${money(res.earning)}` : res.message, 'success');
        ok = true;
    });
    return ok;
}

const tripActions = (o, { details = true } = {}) => html`
    <div class="job-actions">
        ${o.status === 'placed' ? html`<button class="btn btn-primary btn-lg" type="button" disabled>⏳ Waiting for the kitchen</button>` : ''}
        ${o.status === 'preparing' ? html`<button class="btn btn-primary btn-lg" type="button" data-action="pickup" data-id="${o._id}">📦 Picked up from kitchen</button>` : ''}
        ${o.status === 'out_for_delivery' ? html`<button class="btn btn-primary btn-lg" type="button" data-action="deliver" data-id="${o._id}">✅ Delivered to customer</button>` : ''}
        ${o.status === 'placed' || o.status === 'preparing' ? html`<button class="btn btn-ghost" type="button" data-action="release" data-id="${o._id}">Hand back</button>` : ''}
        ${details ? html`<a class="btn btn-ghost" href="#/deliveries/${o._id}">Details</a>` : ''}
    </div>`;

const collectBox = (o) => html`
    <div class="collect ${o.paymentMethod === 'cod' ? '' : 'collect-paid'}">
        ${o.paymentMethod === 'cod'
            ? html`<span>💵 Collect <b>cash</b> from the customer</span><b>${money(o.total)}</b>`
            : html`<span>✅ Paid online. Don't collect money</span><b>${money(o.total)}</b>`}
    </div>`;

// ---- Home --------------------------------------------------------------------
export async function deliveryView(el) {
    let board;
    let fetchedAt = 0;
    let seenRequests = null;
    const load = async () => {
        board = await api(`/delivery/orders?since=${encodeURIComponent(startOfDay(new Date()).toISOString())}`);
        fetchedAt = Date.now();
        // Let the rider know when a new request comes in
        const ids = board.available.map((o) => o._id);
        if (seenRequests && board.online) {
            const fresh = ids.filter((id) => !seenRequests.has(id));
            if (fresh.length) {
                toast(`🔔 ${fresh.length === 1 ? 'New order request' : `${fresh.length} new order requests`} near ${board.available.find((o) => o._id === fresh[0]).area.city}`, 'success');
                navigator.vibrate?.([120, 60, 120]);
            }
        }
        seenRequests = new Set(ids);
    };
    await load();

    const onlineMs = () => board.today.onlineMs + (board.online ? Date.now() - fetchedAt : 0);

    const dutyCard = () => {
        const s = board.shift;
        return html`
            <section class="card duty ${board.online ? 'duty-on' : 'duty-off'}" aria-live="polite">
                <div class="duty-text">
                    <span class="duty-state"><span class="duty-dot" aria-hidden="true"></span>${board.online ? 'You are online' : 'You are offline'}</span>
                    <b>${board.online
                        ? html`Logged in at ${fmtTime(s.startedAt)}`
                        : 'Go online to start getting orders'}</b>
                    <span class="muted small">
                        ${board.today.firstLoginAt ? html`First login today ${fmtTime(board.today.firstLoginAt)} · ` : ''}Login hours today <b data-online-time>${fmtDuration(onlineMs())}</b>
                    </span>
                </div>
                <button type="button" class="duty-toggle" role="switch" aria-checked="${String(board.online)}" data-action="toggle-duty"
                    aria-label="${board.online ? 'Go offline' : 'Go online'}">
                    <span class="duty-knob" aria-hidden="true"></span>
                    <span class="duty-label">${board.online ? 'ONLINE' : 'OFFLINE'}</span>
                </button>
            </section>`;
    };

    const tripCard = (o) => {
        const picked = o.status === 'out_for_delivery';
        const a = o.deliveryAddress;
        return html`
            <article class="card trip trip-${o.status}">
                <header class="trip-head">
                    <div><b>Order ${shortId(o._id)}</b> ${statusBadge(o.status)}</div>
                    <span class="earn-pill" title="What you earn for this order">💰 ${money(o.earning)}</span>
                </header>
                <ol class="trip-route">
                    <li class="stop ${picked ? 'done' : 'current'}">
                        <span class="stop-dot" aria-hidden="true">🍳</span>
                        <div>
                            <small>Pickup</small>
                            <b>${KITCHEN}</b>
                            <span class="muted small">${o.status === 'placed' ? 'Waiting for the kitchen to accept the order'
                                : o.status === 'preparing' ? `Being prepared · accepted ${ago(o.assignedAt || o.updatedAt)}` : 'Picked up ✓'}</span>
                        </div>
                    </li>
                    <li class="stop ${picked ? 'current' : ''}">
                        <span class="stop-dot" aria-hidden="true">📍</span>
                        <div>
                            <small>Drop</small>
                            <b>${o.user?.name || 'Customer'}</b>
                            <span>${a.line1}, ${a.city} ${a.pincode}</span>
                            ${o.notes ? html`<span class="note">“${o.notes}”</span>` : ''}
                            <span class="stop-actions">
                                <a class="btn btn-ghost btn-sm" href="${telHref(o.phone)}">📞 Call customer</a>
                                <a class="btn btn-ghost btn-sm" href="${mapsUrl(a)}" target="_blank" rel="noopener noreferrer">🧭 Directions</a>
                            </span>
                        </div>
                    </li>
                </ol>
                <details class="trip-items">
                    <summary>${plural(o.items.reduce((n, i) => n + i.quantity, 0), 'item')} · ${money(o.total)}</summary>
                    <ul class="plain">${o.items.map((i) => html`<li><span><b>${i.quantity}×</b> ${i.emoji || ''} ${i.name}</span><span class="muted">${money(i.price * i.quantity)}</span></li>`)}</ul>
                </details>
                ${collectBox(o)}
                ${tripActions(o)}
            </article>`;
    };

    const requestCard = (o) => html`
        <article class="card request">
            <header class="trip-head">
                <div><span class="badge status-preparing">🔔 New order</span> <span class="muted small">${ago(o.createdAt)}</span></div>
                <span class="earn-pill earn-pill-lg">Earn ${money(o.earning)}</span>
            </header>
            <div class="request-route">
                <span>🍳 ${KITCHEN}</span><span class="request-arrow" aria-hidden="true">→</span><span>📍 <b>${o.area.city}</b> ${o.area.pincode}</span>
            </div>
            <p class="muted small job-items-line">${plural(o.itemCount, 'item')}: ${itemsLine(o.items)}</p>
            <div class="collect ${o.paymentMethod === 'cod' ? '' : 'collect-paid'}">
                <span>${o.paymentMethod === 'cod' ? '💵 Cash on delivery' : '✅ Paid online'}</span><b>${money(o.total)}</b>
            </div>
            <button class="btn btn-primary btn-block btn-lg" type="button" data-action="accept" data-id="${o._id}">🛵 Accept order</button>
        </article>`;

    const render = () => {
        const t = board.today;
        const first = (store.user?.name || '').split(' ')[0];
        setHTML(el, html`
            <div class="page-head page-head-row">
                <div>
                    <h1>Hi ${first} 👋</h1>
                    <p class="muted">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                </div>
                <span class="muted small live"><span class="pulse" aria-hidden="true"></span> Live</span>
            </div>

            ${dutyCard()}

            <div class="kpis">
                <a class="kpi card kpi-link" href="#/deliveries/earnings"><span>💰 Earnings today</span><b>${money(t.earnings)}</b></a>
                <a class="kpi card kpi-link" href="#/deliveries/history"><span>📦 Orders delivered</span><b>${num(t.deliveries)}</b></a>
                <a class="kpi card kpi-link" href="#/deliveries/earnings"><span>⏱️ Login hours</span><b data-online-time>${fmtDuration(onlineMs())}</b></a>
                <div class="kpi card"><span>💵 Cash in hand</span><b>${money(t.cash)}</b></div>
            </div>

            ${board.mine.length ? html`
                <h2 class="section-title">${board.mine.length === 1 ? 'Current order' : `Current orders (${board.mine.length})`}</h2>
                <div class="jobs">${board.mine.map(tripCard)}</div>` : ''}

            <h2 class="section-title">New order requests ${board.online && board.available.length ? html`<span class="count-pill">${board.available.length}</span>` : ''}</h2>
            ${!board.online
                ? html`<div class="card job-empty">${emptyState('😴', "You're offline", 'Go online to start getting order requests. Your login hours count while you are online.',
                    html`<button class="btn btn-primary" type="button" data-action="toggle-duty">Go online</button>`)}</div>`
                : board.available.length
                    ? html`<div class="jobs">${board.available.map(requestCard)}</div>`
                    : html`<div class="card job-empty">${emptyState('🔎', 'Looking for orders…', 'New requests show up here as soon as the kitchen starts preparing them. Stay online.')}</div>`}
        `);
    };

    const refresh = async () => { await load(); if (el.isConnected) render(); };

    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;

        if (action === 'toggle-duty') {
            if (board.online) {
                if (board.mine.length) {
                    toast(`Finish your ${board.mine.length === 1 ? 'current order' : 'current orders'} before going offline`, 'error');
                    return;
                }
                if (!(await confirmDialog("Go offline? You won't get new orders and your login hours stop until you go online again.", { confirmText: 'Go offline', danger: true }))) return;
            }
            await withBusy(btn, async () => {
                try {
                    const { message } = await api(`/delivery/${board.online ? 'offline' : 'online'}`, { method: 'POST' });
                    toast(message, 'success');
                } finally { await refresh(); }
            });
            return;
        }

        try {
            await runAction(btn, id, action, board.mine.find((o) => o._id === id));
        } finally {
            // Always reload: on a conflict (e.g. another rider was faster) the board is out of date
            if (el.isConnected) await refresh().catch(() => {});
        }
    });

    render();

    const poll = setInterval(async () => {
        if (document.querySelector('.modal-wrap')) return;
        try { await refresh(); } catch { /* try again next tick */ }
    }, POLL_MS);
    // The login-hours clock moves between polls
    const tick = setInterval(() => {
        el.querySelectorAll('[data-online-time]').forEach((n) => { n.textContent = fmtDuration(onlineMs()); });
    }, TICK_MS);
    return () => { clearInterval(poll); clearInterval(tick); };
}

// ---- History -----------------------------------------------------------------
export async function deliveryHistoryView(el, { params }) {
    let range = RANGES[params.get('range')] ? params.get('range') : 'today';
    let data;

    const load = async () => {
        const [from, to] = RANGES[range].get(new Date());
        data = await loadActivity(from, to);
    };

    const render = () => {
        const list = [...data.deliveries].sort((a, b) => new Date(b.deliveredAt) - new Date(a.deliveredAt));
        const earnings = list.reduce((s, d) => s + d.earning, 0);
        const cash = list.filter((d) => d.paymentMethod === 'cod').reduce((s, d) => s + d.total, 0);
        const times = list.map((d) => minutesBetween(d.assignedAt, d.deliveredAt)).filter((m) => m !== null);
        const avg = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null;

        const days = [];
        for (const d of list) {
            const key = dayKey(d.deliveredAt);
            let day = days.find((x) => x.key === key);
            if (!day) days.push(day = { key, date: d.deliveredAt, items: [] });
            day.items.push(d);
        }

        setHTML(el, html`
            <div class="page-head">
                <h1>🧾 Order history</h1>
                <p class="muted">Every order you delivered, with what you earned on it.</p>
            </div>
            ${rangeChips(['today', 'yesterday', 'week', 'month'], range)}
            <div class="kpis kpis-spaced">
                <div class="kpi card"><span>📦 Orders</span><b>${num(list.length)}</b></div>
                <div class="kpi card"><span>💰 Earnings</span><b>${money(earnings)}</b></div>
                <div class="kpi card"><span>💵 Cash collected</span><b>${money(cash)}</b></div>
                <div class="kpi card"><span>⏱️ Avg. accept → deliver</span><b>${avg === null ? '–' : `${avg} min`}</b></div>
            </div>
            ${days.length ? days.map((day) => html`
                <section class="card table-wrap history-day">
                    <header class="history-day-head">
                        <b>${fmtDay(day.date)}</b>
                        <span class="muted small">${plural(day.items.length, 'order')} · ${money(day.items.reduce((s, d) => s + d.earning, 0))} earned</span>
                    </header>
                    <table class="table table-clickable">
                        <thead><tr><th>Delivered</th><th>Order</th><th>Customer</th><th>Area</th><th>Took</th><th class="num">Bill</th><th class="num">You earned</th></tr></thead>
                        <tbody>${day.items.map((d) => {
                            const took = minutesBetween(d.assignedAt, d.deliveredAt);
                            return html`
                                <tr data-href="#/deliveries/${d._id}">
                                    <td>${fmtTime(d.deliveredAt)}</td>
                                    <td><a class="link" href="#/deliveries/${d._id}"><b>${shortId(d._id)}</b></a></td>
                                    <td>${d.customer}</td>
                                    <td>${d.area.city} ${d.area.pincode}</td>
                                    <td>${took === null ? '–' : `${took} min`}</td>
                                    <td class="num">${money(d.total)} <span class="muted small">${d.paymentMethod === 'cod' ? 'cash' : 'paid'}</span></td>
                                    <td class="num ok">${money(d.earning)}</td>
                                </tr>`;
                        })}</tbody>
                    </table>
                </section>`)
            : html`<div class="card job-empty">${emptyState('📭', 'No deliveries', `You didn't deliver any orders ${RANGES[range].label.toLowerCase()}.`,
                html`<a class="btn btn-primary" href="#/deliveries">Go to home</a>`)}</div>`}
        `);
    };

    await load();
    render();

    el.addEventListener('click', async (e) => {
        const chip = e.target.closest('[data-range]');
        if (chip) {
            range = chip.dataset.range;
            history.replaceState(null, '', `#/deliveries/history?range=${range}`);
            await load();
            render();
            return;
        }
        const row = e.target.closest('tr[data-href]');
        if (row && !e.target.closest('a')) location.hash = row.dataset.href;
    });
}

// ---- Earnings & login hours --------------------------------------------------
export async function deliveryEarningsView(el, { params }) {
    let range = RANGES[params.get('range')] ? params.get('range') : 'week';
    let data;
    let bounds;

    const load = async () => {
        bounds = RANGES[range].get(new Date());
        data = await loadActivity(...bounds);
    };

    const render = () => {
        const [from, to] = bounds;
        const { shifts, deliveries } = data;
        const loginMs = shifts.reduce((s, sh) => s + overlapMs(sh, from, to), 0);
        const earnings = deliveries.reduce((s, d) => s + d.earning, 0);
        const perHour = loginMs >= 60000 ? earnings / (loginMs / 3600000) : 0;

        // One row per day that had any activity, newest first
        const days = [];
        const last = new Date(Math.min(to.getTime() - 1, Date.now()));
        for (let day = startOfDay(last); day >= from; day = addDays(day, -1)) {
            const next = addDays(day, 1);
            const dayShifts = shifts.filter((sh) => overlapMs(sh, day, next) > 0);
            const dayDeliveries = deliveries.filter((d) => new Date(d.deliveredAt) >= day && new Date(d.deliveredAt) < next);
            if (!dayShifts.length && !dayDeliveries.length) continue;
            const starts = dayShifts.map((sh) => Math.max(new Date(sh.startedAt), day));
            const ends = dayShifts.map((sh) => Math.min(sh.endedAt ? new Date(sh.endedAt) : Date.now(), next.getTime()));
            days.push({
                date: day,
                firstLogin: starts.length ? new Date(Math.min(...starts)) : null,
                lastLogout: dayShifts.some((sh) => sh.isOpen) && day.getTime() === startOfDay(new Date()).getTime() ? 'now' : ends.length ? new Date(Math.max(...ends)) : null,
                loginMs: dayShifts.reduce((s, sh) => s + overlapMs(sh, day, next), 0),
                orders: dayDeliveries.length,
                earnings: dayDeliveries.reduce((s, d) => s + d.earning, 0),
                cash: dayDeliveries.filter((d) => d.paymentMethod === 'cod').reduce((s, d) => s + d.total, 0),
            });
        }

        const inShift = (sh) => deliveries.filter((d) => {
            const t = new Date(d.deliveredAt).getTime();
            return t >= new Date(sh.startedAt).getTime() && t <= (sh.endedAt ? new Date(sh.endedAt).getTime() : Date.now());
        });

        setHTML(el, html`
            <div class="page-head">
                <h1>💰 Earnings &amp; login hours</h1>
                <p class="muted">${payText()} Login hours count while you are online.</p>
            </div>
            ${rangeChips(['today', 'week', 'lastweek', 'month'], range)}
            <div class="kpis kpis-spaced">
                <div class="kpi card kpi-hero"><span>💰 Total earnings</span><b>${money(earnings)}</b></div>
                <div class="kpi card"><span>⏱️ Login hours</span><b>${fmtDuration(loginMs)}</b></div>
                <div class="kpi card"><span>📦 Orders delivered</span><b>${num(deliveries.length)}</b></div>
                <div class="kpi card"><span>📈 Earnings per hour</span><b>${money(Math.round(perHour))}</b></div>
            </div>

            <h2 class="section-title">Day by day</h2>
            ${days.length ? html`
                <div class="card table-wrap">
                    <table class="table">
                        <thead><tr><th>Day</th><th>First login</th><th>Last logout</th><th>Login hours</th><th class="num">Orders</th><th class="num">Cash collected</th><th class="num">Earnings</th></tr></thead>
                        <tbody>${days.map((d) => html`
                            <tr>
                                <td><b>${fmtDay(d.date)}</b></td>
                                <td>${d.firstLogin ? fmtTime(d.firstLogin) : '–'}</td>
                                <td>${d.lastLogout === 'now' ? html`<span class="ok">Online now</span>` : d.lastLogout ? fmtTime(d.lastLogout) : '–'}</td>
                                <td>${fmtDuration(d.loginMs)}</td>
                                <td class="num">${num(d.orders)}</td>
                                <td class="num">${money(d.cash)}</td>
                                <td class="num ok"><b>${money(d.earnings)}</b></td>
                            </tr>`)}
                        </tbody>
                    </table>
                </div>`
            : html`<p class="muted">No activity ${RANGES[range].label.toLowerCase()}.</p>`}

            <h2 class="section-title">Login sessions</h2>
            ${shifts.length ? html`
                <div class="card table-wrap">
                    <table class="table">
                        <thead><tr><th>Date</th><th>Logged in</th><th>Logged out</th><th>Duration</th><th class="num">Orders</th><th class="num">Earned</th><th>Ended by</th></tr></thead>
                        <tbody>${shifts.map((sh) => {
                            const done = inShift(sh);
                            return html`
                                <tr>
                                    <td>${fmtDay(sh.startedAt)}</td>
                                    <td>${fmtTime(sh.startedAt)}</td>
                                    <td>${sh.isOpen ? html`<span class="ok">● Online now</span>` : fmtTime(sh.endedAt)}</td>
                                    <td>${fmtDuration((sh.endedAt ? new Date(sh.endedAt) : Date.now()) - new Date(sh.startedAt))}</td>
                                    <td class="num">${num(done.length)}</td>
                                    <td class="num">${money(done.reduce((s, d) => s + d.earning, 0))}</td>
                                    <td class="muted small">${sh.isOpen ? '–' : END_REASONS[sh.endReason] || '–'}</td>
                                </tr>`;
                        })}</tbody>
                    </table>
                </div>`
            : html`<p class="muted">No login sessions ${RANGES[range].label.toLowerCase()}.</p>`}
        `);
    };

    await load();
    render();

    el.addEventListener('click', async (e) => {
        const chip = e.target.closest('[data-range]');
        if (!chip) return;
        range = chip.dataset.range;
        history.replaceState(null, '', `#/deliveries/earnings?range=${range}`);
        await load();
        render();
    });
}

// ---- One order ---------------------------------------------------------------
export async function deliveryOrderView(el, { match, navigate }) {
    const id = match[1];
    let res;
    const load = async () => { res = await api(`/delivery/orders/${id}`); };
    await load();

    const render = () => {
        const o = res.order;
        if (!res.mine) {
            // An open request someone else might take
            setHTML(el, html`
                <a class="back-link" href="#/deliveries">← Home</a>
                <div class="page-head"><h1>New order ${shortId(o._id)}</h1><p class="muted">Accept it to see the customer's address and phone.</p></div>
                <div class="card request detail-narrow">
                    <div class="request-route"><span>🍳 ${KITCHEN}</span><span class="request-arrow" aria-hidden="true">→</span><span>📍 <b>${o.area.city}</b> ${o.area.pincode}</span></div>
                    <ul class="plain bill-items">${o.items.map((i) => html`<li><span><b>${i.quantity}×</b> ${i.emoji || ''} ${i.name}</span></li>`)}</ul>
                    <div class="collect"><span>${o.paymentMethod === 'cod' ? '💵 Cash on delivery' : '✅ Paid online'}</span><b>${money(o.total)}</b></div>
                    <button class="btn btn-primary btn-block btn-lg" type="button" data-action="accept" data-id="${o._id}">🛵 Accept order · earn ${money(o.earning)}</button>
                </div>`);
            return;
        }

        const active = ['placed', 'preparing', 'out_for_delivery'].includes(o.status);
        const steps = [
            ['🧾', 'Order placed', o.createdAt],
            ['🛵', 'Accepted by you', o.assignedAt],
            ['📦', 'Picked up from the kitchen', o.pickedUpAt],
            ['✅', 'Delivered to the customer', o.deliveredAt],
        ];
        const currentStep = steps.findIndex(([, , at]) => !at);
        const took = minutesBetween(o.assignedAt, o.deliveredAt);
        const ride = minutesBetween(o.pickedUpAt, o.deliveredAt);
        const a = o.deliveryAddress;

        setHTML(el, html`
            <a class="back-link" href="${active ? '#/deliveries' : '#/deliveries/history'}">← ${active ? 'Home' : 'History'}</a>
            <div class="page-head page-head-row">
                <div>
                    <h1>Order ${shortId(o._id)} ${statusBadge(o.status)}</h1>
                    <p class="muted">Placed ${fmtDateTime(o.createdAt)}${took !== null ? ` · delivered ${took} min after you accepted it` : ''}</p>
                </div>
                <span class="earn-pill earn-pill-lg">${o.status === 'delivered' ? 'You earned' : o.status === 'cancelled' ? 'Cancelled' : 'You earn'} ${money(o.earning)}</span>
            </div>

            <div class="order-detail">
                <div class="stack">
                    ${active ? html`<div class="card">${tripActions(o, { details: false })}</div>` : ''}
                    <section class="card">
                        <h2>Customer</h2>
                        <p class="detail-who"><b>👤 ${o.customer.name}</b>
                            ${o.customer.phone ? html`<a class="btn btn-ghost btn-sm" href="${telHref(o.customer.phone)}">📞 ${o.customer.phone}</a>` : ''}</p>
                        ${active
                            ? html`
                                <p class="job-address">📍 ${a.line1}<br>${a.city} ${a.pincode}</p>
                                <a class="btn btn-ghost btn-sm" href="${mapsUrl(a)}" target="_blank" rel="noopener noreferrer">🧭 Directions</a>
                                ${o.notes ? html`<p class="note">“${o.notes}”</p>` : ''}`
                            : html`<p class="muted small">📍 ${a.city} ${a.pincode}. The full address and phone number are hidden once an order is finished.</p>`}
                    </section>
                    <section class="card">
                        <h2>Timeline</h2>
                        ${o.status === 'cancelled'
                            ? html`<div class="cancelled-note"><span>✕</span><p>This order was cancelled${o.statusHistory?.length ? ` at ${fmtTime(o.statusHistory.at(-1).at)}` : ''}.</p></div>`
                            : html`
                                <ol class="timeline">${steps.map(([icon, label, at], i) => html`
                                    <li class="${at ? 'done' : i === currentStep ? 'current' : ''}">
                                        <span class="dot" aria-hidden="true">${icon}</span>
                                        <div><b>${label}</b><span class="muted small">${at ? fmtDateTime(at) : i === currentStep ? 'Next' : '–'}</span></div>
                                    </li>`)}
                                </ol>
                                ${ride !== null ? html`<p class="muted small">Ride to the customer took ${ride} min.</p>` : ''}`}
                    </section>
                </div>

                <section class="card">
                    <h2>Items &amp; bill</h2>
                    <ul class="plain bill-items">${o.items.map((i) => html`
                        <li><span><b>${i.quantity}×</b> ${i.emoji || ''} ${i.name}</span><span>${money(i.price * i.quantity)}</span></li>`)}
                    </ul>
                    <dl class="totals">
                        <div><dt>Item total</dt><dd>${money(o.subtotal)}</dd></div>
                        <div><dt>Delivery fee</dt><dd>${o.deliveryFee ? money(o.deliveryFee) : 'Free'}</dd></div>
                        <div><dt>Taxes</dt><dd>${money(o.tax)}</dd></div>
                        <div class="grand"><dt>Bill total</dt><dd>${money(o.total)}</dd></div>
                    </dl>
                    ${o.status === 'delivered'
                        ? html`<div class="collect ${o.paymentMethod === 'cod' ? '' : 'collect-paid'}"><span>${o.paymentMethod === 'cod' ? '💵 Cash collected' : '✅ Paid online'}</span><b>${money(o.total)}</b></div>`
                        : o.status === 'cancelled' ? '' : collectBox(o)}
                    <div class="earning-box"><span>💰 Your earning for this order</span><b>${money(o.earning)}</b></div>
                    <p class="muted small">${payText()}</p>
                </section>
            </div>`);
    };

    render();

    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action } = btn.dataset;
        const ok = await runAction(btn, id, action, res.mine ? res.order : null);
        if (!el.isConnected) return;
        if (ok && action === 'release') { navigate('#/deliveries'); return; }
        try { await load(); render(); } catch (err) {
            if (err.status === 404) navigate('#/deliveries'); // another rider took it
            else toast(err.message, 'error');
        }
    });
}
