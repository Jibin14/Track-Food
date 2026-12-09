import { api } from '../api.js';
import { store, addToCart } from '../store.js';
import {
    html, setHTML, money, num, fmtDateTime, shortId, statusBadge, statusLabel,
    toast, confirmDialog, withBusy, emptyState, mealForNow, MEAL_LABELS,
} from '../ui.js';
import { openCart } from './cart.js';

const STEPS = ['placed', 'preparing', 'out_for_delivery', 'delivered'];
const STEP_ICONS = { placed: '🧾', preparing: '👩‍🍳', out_for_delivery: '🛵', delivered: '✅' };
const ACTIVE = new Set(['placed', 'preparing', 'out_for_delivery']);
const POLL_MS = 15000;

const itemsSummary = (items) =>
    items.map((i) => `${i.quantity}× ${i.name}`).join(', ');

// Puts the order's items back in the cart; skips what's gone or sold out
function reorder(order) {
    let added = 0;
    const skipped = [];
    for (const line of order.items) {
        const item = store.menu.find((m) => m._id === String(line.menuItem));
        if (item && item.available) { addToCart(item._id, line.quantity); added++; }
        else skipped.push(line.name);
    }
    if (added) {
        toast(skipped.length ? `Added to cart. Not available now: ${skipped.join(', ')}` : 'Items added to your cart', 'success');
        openCart();
    } else {
        toast('None of these items are available right now', 'error');
    }
}

// ---- List ------------------------------------------------------------------
export async function ordersView(el) {
    const load = async () => {
        const { orders } = await api('/orders');
        return orders;
    };
    let orders = await load();

    const render = () => {
        if (!orders.length) {
            setHTML(el, html`
                <div class="page-head"><h1>My orders</h1></div>
                ${emptyState('🧾', 'No orders yet', 'When you order, you can follow it here from the kitchen to your door.',
                    html`<a class="btn btn-primary" href="#/">Order something tasty</a>`)}`);
            return;
        }
        const active = orders.filter((o) => ACTIVE.has(o.status));
        const past = orders.filter((o) => !ACTIVE.has(o.status));
        const row = (o) => html`
            <article class="order-row card">
                <a class="order-row-main" href="#/orders/${o._id}">
                    <div class="order-emojis" aria-hidden="true">${o.items.slice(0, 3).map((i) => html`<span>${i.emoji || '🍽️'}</span>`)}</div>
                    <div class="order-row-text">
                        <div class="order-row-top"><b>${shortId(o._id)}</b> ${statusBadge(o.status)}</div>
                        <div class="muted small">${fmtDateTime(o.createdAt)} · ${o.items.reduce((n, i) => n + i.quantity, 0)} items</div>
                        <div class="order-items-line">${itemsSummary(o.items)}</div>
                    </div>
                    <div class="order-row-total"><b>${money(o.total)}</b></div>
                </a>
                <div class="order-row-actions">
                    <a class="btn btn-ghost btn-sm" href="#/orders/${o._id}">${ACTIVE.has(o.status) ? 'Track order' : 'View details'}</a>
                    <button class="btn btn-ghost btn-sm" type="button" data-action="reorder" data-id="${o._id}">↻ Reorder</button>
                </div>
            </article>`;

        setHTML(el, html`
            <div class="page-head"><h1>My orders</h1></div>
            ${active.length ? html`<h2 class="section-title">In progress</h2><div class="order-list">${active.map(row)}</div>` : ''}
            ${past.length ? html`<h2 class="section-title">Past orders</h2><div class="order-list">${past.map(row)}</div>` : ''}`);
    };

    render();

    el.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action="reorder"]');
        if (!btn) return;
        const order = orders.find((o) => o._id === btn.dataset.id);
        if (order) reorder(order);
    });

    // Refresh while something is on its way
    const timer = setInterval(async () => {
        if (!orders.some((o) => ACTIVE.has(o.status)) || document.hidden) return;
        try { orders = await load(); if (el.isConnected) render(); } catch { /* try again next tick */ }
    }, POLL_MS);
    return () => clearInterval(timer);
}

// ---- Detail ----------------------------------------------------------------
export async function orderDetailView(el, { match }) {
    const id = match[1];
    let order = (await api(`/orders/${id}`)).order;

    const timeline = () => {
        const reached = new Map(order.statusHistory.map((h) => [h.status, h.at]));
        if (order.status === 'cancelled') {
            return html`
                <div class="cancelled-note">
                    <span aria-hidden="true">✕</span>
                    <div><b>This order was cancelled</b><p class="muted small">${fmtDateTime(reached.get('cancelled') || order.updatedAt)}</p></div>
                </div>`;
        }
        const currentIdx = STEPS.indexOf(order.status);
        return html`
            <ol class="timeline">
                ${STEPS.map((s, idx) => html`
                    <li class="${idx < currentIdx ? 'done' : idx === currentIdx ? 'current' : ''}">
                        <span class="dot" aria-hidden="true">${STEP_ICONS[s]}</span>
                        <div>
                            <b>${statusLabel(s)}</b>
                            <span class="muted small">${reached.get(s) ? fmtDateTime(reached.get(s)) : idx === currentIdx + 1 ? 'Up next' : ''}</span>
                        </div>
                    </li>`)}
            </ol>`;
    };

    const nutrition = () => order.items.reduce((n, i) => {
        for (const k of ['calories', 'protein', 'carbs', 'fat']) n[k] += (i[k] || 0) * i.quantity;
        return n;
    }, { calories: 0, protein: 0, carbs: 0, fat: 0 });

    const render = () => {
        const n = nutrition();
        const canLog = !order.loggedToTracker && order.status !== 'cancelled';
        setHTML(el, html`
            <div class="page-head">
                <a href="#/orders" class="back">← All orders</a>
                <h1>Order ${shortId(order._id)} ${statusBadge(order.status)}</h1>
                <p class="muted">Placed ${fmtDateTime(order.createdAt)}</p>
            </div>

            <div class="order-detail">
                <div class="stack">
                    <section class="card">
                        <h2>Status</h2>
                        ${timeline()}
                        ${ACTIVE.has(order.status) ? html`<p class="muted small live"><span class="pulse" aria-hidden="true"></span> Updates automatically</p>` : ''}
                    </section>

                    <section class="card">
                        <h2>Items</h2>
                        <ul class="summary-lines">
                            ${order.items.map((i) => html`
                                <li>
                                    <span>${i.emoji || '🍽️'} ${i.name} <span class="muted">× ${i.quantity}</span>
                                        <span class="muted small block">${num(i.calories * i.quantity)} kcal · P ${num(i.protein * i.quantity)}g · C ${num(i.carbs * i.quantity)}g · F ${num(i.fat * i.quantity)}g</span></span>
                                    <b>${money(i.price * i.quantity)}</b>
                                </li>`)}
                        </ul>
                        <dl class="totals">
                            <div><dt>Subtotal</dt><dd>${money(order.subtotal)}</dd></div>
                            <div><dt>Delivery</dt><dd>${order.deliveryFee ? money(order.deliveryFee) : html`<span class="free">FREE</span>`}</dd></div>
                            <div><dt>Taxes</dt><dd>${money(order.tax)}</dd></div>
                            <div class="grand"><dt>Total</dt><dd>${money(order.total)}</dd></div>
                        </dl>
                        <p class="muted small">Payment: ${order.paymentMethod === 'cod' ? 'Cash on delivery' : order.paymentMethod}</p>
                    </section>
                </div>

                <div class="stack">
                    <section class="card tracker-cta">
                        <h2>📊 Food diary</h2>
                        <div class="nutrition-strip">
                            <div><b>${num(n.calories)}</b><span>kcal</span></div>
                            <div><b>${num(n.protein)}g</b><span>protein</span></div>
                            <div><b>${num(n.carbs)}g</b><span>carbs</span></div>
                            <div><b>${num(n.fat)}g</b><span>fat</span></div>
                        </div>
                        ${order.loggedToTracker
                            ? html`<p class="ok">✓ Logged in your food diary. <a href="#/tracker">See today →</a></p>`
                            : canLog ? html`
                                <div class="log-row">
                                    <label class="sr-only" for="logMeal">Meal</label>
                                    <select id="logMeal" data-role="meal">
                                        ${store.config.mealTypes.map((m) => html`<option value="${m}" ${m === mealForNow() ? 'selected' : ''}>${MEAL_LABELS[m]}</option>`)}
                                    </select>
                                    <button class="btn btn-primary" type="button" data-action="log">Log to my diary</button>
                                </div>
                                <p class="muted small">Adds each item with its calories and macros to today's diary.</p>`
                            : html`<p class="muted small">Cancelled orders can't be logged.</p>`}
                    </section>

                    <section class="card">
                        <h2>Delivery</h2>
                        ${order.deliveryPartner && order.status !== 'cancelled' ? html`
                            <div class="rider-card">
                                <span class="avatar avatar-admin" aria-hidden="true">🛵</span>
                                <div>
                                    <span class="muted small">${order.status === 'delivered' ? 'Delivered by' : order.status === 'out_for_delivery' ? 'On the way with' : 'Your delivery partner'}</span>
                                    <b class="block">${order.deliveryPartner.name}</b>
                                </div>
                                ${order.deliveryPartner.phone && order.status !== 'delivered'
                                    ? html`<a class="btn btn-ghost btn-sm" href="tel:${order.deliveryPartner.phone.replace(/[^\d+]/g, '')}">📞 Call</a>` : ''}
                            </div>` : ''}
                        <p>${order.deliveryAddress.line1}<br>${order.deliveryAddress.city} ${order.deliveryAddress.pincode}</p>
                        <p class="muted">📞 ${order.phone}</p>
                        ${order.notes ? html`<p class="note">“${order.notes}”</p>` : ''}
                    </section>

                    <div class="actions">
                        <button class="btn btn-ghost" type="button" data-action="reorder">↻ Reorder</button>
                        ${order.status === 'placed' ? html`<button class="btn btn-danger-ghost" type="button" data-action="cancel">Cancel order</button>` : ''}
                    </div>
                </div>
            </div>`);
    };

    render();

    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;

        if (action === 'reorder') reorder(order);

        if (action === 'cancel') {
            if (!(await confirmDialog('Cancel this order? This cannot be undone.', { confirmText: 'Cancel order', danger: true }))) return;
            await withBusy(btn, async () => {
                order = (await api(`/orders/${id}/cancel`, { method: 'POST' })).order;
                toast('Your order was cancelled');
                render();
            });
        }

        if (action === 'log') {
            const mealType = el.querySelector('[data-role="meal"]').value;
            await withBusy(btn, async () => {
                const res = await api(`/orders/${id}/log`, { method: 'POST', body: { mealType } });
                order = res.order;
                toast(`Added ${res.count} item${res.count === 1 ? '' : 's'} to your food diary 📊`, 'success');
                render();
            });
        }
    });

    const timer = setInterval(async () => {
        if (!ACTIVE.has(order.status) || document.hidden) return;
        try {
            const fresh = (await api(`/orders/${id}`)).order;
            if (fresh.updatedAt === order.updatedAt) return; // nothing changed; keep the page as the user left it
            if (fresh.status !== order.status) toast(`Order ${shortId(id)}: ${statusLabel(fresh.status)}`, 'success');
            order = fresh;
            if (el.isConnected) render();
        } catch { /* try again next tick */ }
    }, POLL_MS);
    return () => clearInterval(timer);
}
