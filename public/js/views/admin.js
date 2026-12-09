import { api, qs } from '../api.js';
import { store, loadMenu } from '../store.js';
import {
    html, setHTML, money, num, fmtDateTime, shortId, statusBadge, statusLabel, toast,
    confirmDialog, openModal, formValues, withBusy, emptyState, isSameDay, TAG_LABELS,
} from '../ui.js';

const POLL_MS = 20000;
const NEXT_LABEL = {
    preparing: '👩‍🍳 Start preparing',
    out_for_delivery: '🛵 Send out',
    delivered: '✅ Mark delivered',
    cancelled: 'Cancel',
};

export async function adminView(el) {
    const state = { tab: 'orders', status: 'active', orders: [] };

    const loadOrders = async () => {
        const { orders } = await api(`/orders/admin/all${qs({ status: state.status === 'active' || state.status === 'all' ? '' : state.status })}`);
        state.orders = state.status === 'active'
            ? orders.filter((o) => ['placed', 'preparing', 'out_for_delivery'].includes(o.status))
            : orders;
        state.allForStats = state.status === 'active' || state.status === 'all' ? orders : state.allForStats;
    };

    await Promise.all([loadOrders(), loadMenu()]);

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

    const render = () => {
        setHTML(el, html`
            <div class="page-head page-head-row">
                <div><h1>Admin</h1><p class="muted">Run the kitchen: move orders along and manage the menu.</p></div>
                <span class="muted small live"><span class="pulse" aria-hidden="true"></span> Orders refresh automatically</span>
            </div>
            ${stats()}
            <div class="tabs" role="tablist">
                <button type="button" role="tab" class="tab ${state.tab === 'orders' ? 'active' : ''}" data-tab="orders" aria-selected="${state.tab === 'orders'}">🧾 Orders</button>
                <button type="button" role="tab" class="tab ${state.tab === 'menu' ? 'active' : ''}" data-tab="menu" aria-selected="${state.tab === 'menu'}">🍲 Menu</button>
            </div>
            <div class="tab-panel">${state.tab === 'orders' ? ordersPanel() : menuPanel()}</div>`);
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
        if (tab) { state.tab = tab.dataset.tab; render(); return; }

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

    el.addEventListener('change', async (e) => {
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
        // Don't redraw under an open dialog or on the menu tab
        if (document.hidden || state.tab !== 'orders' || document.querySelector('.modal-wrap')) return;
        try { await loadOrders(); if (el.isConnected) render(); } catch { /* next tick */ }
    }, POLL_MS);
    return () => clearInterval(timer);
}
