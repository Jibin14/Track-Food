// Slide-in cart drawer, available on every page.
import { store, on, setCartQty, clearCart, cartTotals } from '../store.js';
import { html, setHTML, money, num, emptyState } from '../ui.js';

let drawer;
let backdrop;
let navigate;

export function initCart(opts) {
    navigate = opts.navigate;
    drawer = document.getElementById('cartDrawer');
    backdrop = document.getElementById('backdrop');

    backdrop.addEventListener('click', closeCart);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && drawer.classList.contains('open') && !document.querySelector('.modal-wrap')) closeCart();
    });

    drawer.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'close') closeCart();
        if (action === 'inc') setCartQty(id, (store.cart[id] || 0) + 1);
        if (action === 'dec') setCartQty(id, (store.cart[id] || 0) - 1);
        if (action === 'remove') setCartQty(id, 0);
        if (action === 'clear') clearCart();
        if (action === 'browse') { closeCart(); navigate('#/'); }
        if (action === 'checkout') { closeCart(); navigate('#/checkout'); }
    });

    on('cart', () => { if (drawer.classList.contains('open')) render(); });
    on('menu', () => { if (drawer.classList.contains('open')) render(); });
}

export function openCart() {
    render();
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    drawer.removeAttribute('inert');
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add('show'));
    document.body.classList.add('no-scroll');
    drawer.querySelector('[data-action="close"]')?.focus();
}

export function closeCart() {
    if (!drawer?.classList.contains('open')) return;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('inert', '');
    backdrop.classList.remove('show');
    setTimeout(() => { backdrop.hidden = true; }, 200);
    document.body.classList.remove('no-scroll');
    document.getElementById('cartBtn')?.focus();
}

// Shared by the drawer and the checkout page
export function totalsBlock(t, { showFreeDelivery = true } = {}) {
    const c = store.config;
    const progress = Math.min((t.subtotal / c.freeDeliveryMin) * 100, 100);
    return html`
        ${showFreeDelivery ? html`
            <div class="free-delivery ${t.toFreeDelivery ? '' : 'done'}">
                <span>${t.toFreeDelivery
                    ? html`Add <b>${money(t.toFreeDelivery)}</b> more for free delivery`
                    : html`🎉 You've unlocked <b>free delivery</b>`}</span>
                <div class="bar"><span style="width:${progress.toFixed(1)}%"></span></div>
            </div>` : ''}
        <dl class="totals">
            <div><dt>Subtotal</dt><dd>${money(t.subtotal)}</dd></div>
            <div><dt>Delivery</dt><dd>${t.deliveryFee ? money(t.deliveryFee) : html`<span class="free">FREE</span>`}</dd></div>
            <div><dt>Taxes (${num(c.taxRate * 100, 1)}%)</dt><dd>${money(t.tax)}</dd></div>
            <div class="grand"><dt>Total</dt><dd>${money(t.total)}</dd></div>
        </dl>`;
}

export function nutritionStrip(n, goalCalories) {
    const pct = goalCalories ? Math.round((n.calories / goalCalories) * 100) : null;
    return html`
        <div class="nutrition-strip">
            <div><b>${num(n.calories)}</b><span>kcal</span></div>
            <div><b>${num(n.protein)}g</b><span>protein</span></div>
            <div><b>${num(n.carbs)}g</b><span>carbs</span></div>
            <div><b>${num(n.fat)}g</b><span>fat</span></div>
        </div>
        ${pct !== null ? html`<p class="hint">This is about <b>${pct}%</b> of your daily ${num(goalCalories)} kcal goal.</p>` : ''}`;
}

function render() {
    const t = cartTotals();
    const goal = store.user?.goals?.calories;

    setHTML(drawer, html`
        <div class="drawer-head">
            <h2>Your cart</h2>
            ${t.lines.length ? html`<button class="link-btn" type="button" data-action="clear">Clear</button>` : ''}
            <button class="icon-btn" type="button" data-action="close" aria-label="Close cart">✕</button>
        </div>
        ${t.lines.length === 0
            ? html`<div class="drawer-body">${emptyState('🛒', 'Your cart is empty', 'Add something tasty from the menu.',
                html`<button class="btn btn-primary" type="button" data-action="browse">Browse the menu</button>`)}</div>`
            : html`
                <div class="drawer-body">
                    <ul class="cart-lines">
                        ${t.lines.map(({ item, qty }) => html`
                            <li class="cart-line ${item.available ? '' : 'unavailable'}">
                                <span class="cart-emoji" aria-hidden="true">${item.emoji}</span>
                                <div class="cart-line-main">
                                    <div class="cart-line-name">${item.name}</div>
                                    <div class="muted small">${money(item.price)} · ${num(item.calories)} kcal each</div>
                                    ${item.available ? '' : html`<div class="warn small">Sold out, remove to continue</div>`}
                                </div>
                                <div class="cart-line-side">
                                    <div class="stepper" role="group" aria-label="Quantity of ${item.name}">
                                        <button type="button" data-action="dec" data-id="${item._id}" aria-label="One less">−</button>
                                        <span>${qty}</span>
                                        <button type="button" data-action="inc" data-id="${item._id}" aria-label="One more"
                                            ${qty >= store.config.maxQtyPerItem ? 'disabled' : ''}>+</button>
                                    </div>
                                    <b>${money(item.price * qty)}</b>
                                </div>
                            </li>`)}
                    </ul>
                    <section class="drawer-section">
                        <h3>Nutrition in this order</h3>
                        ${nutritionStrip(t.nutrition, goal)}
                    </section>
                </div>
                <div class="drawer-foot">
                    ${totalsBlock(t)}
                    <button class="btn btn-primary btn-block btn-lg" type="button" data-action="checkout" ${t.unavailable.length ? 'disabled' : ''}>
                        Checkout · ${money(t.total)}
                    </button>
                </div>`}
    `);
}
