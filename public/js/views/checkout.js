import { api } from '../api.js';
import { store, on, cartTotals, clearCart, refreshUser } from '../store.js';
import { html, setHTML, money, num, toast, formValues, withBusy, emptyState } from '../ui.js';
import { totalsBlock, nutritionStrip } from './cart.js';

export async function checkoutView(el, { navigate }) {
    const user = store.user;
    const addr = user.address || {};

    const render = () => {
        const t = cartTotals();
        if (!t.lines.length) {
            setHTML(el, emptyState('🛒', 'Your cart is empty', 'Add a few dishes before checking out.',
                html`<a class="btn btn-primary" href="#/">Browse the menu</a>`));
            return;
        }
        setHTML(el, html`
            <div class="page-head">
                <a href="#/" class="back">← Keep shopping</a>
                <h1>Checkout</h1>
            </div>
            <div class="checkout">
                <form class="card form" data-role="form" novalidate>
                    <h2>Delivery details</h2>
                    <label>Address<input name="line1" autocomplete="street-address" maxlength="200" required
                        placeholder="House / flat, street, area" value="${addr.line1 || ''}"></label>
                    <div class="form-row">
                        <label>City<input name="city" autocomplete="address-level2" maxlength="60" required value="${addr.city || ''}"></label>
                        <label>PIN code<input name="pincode" autocomplete="postal-code" maxlength="10" required
                            inputmode="numeric" value="${addr.pincode || ''}"></label>
                    </div>
                    <label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="16" required
                        placeholder="+91 98765 43210" value="${user.phone || ''}"></label>
                    <label><span>Notes for the kitchen or rider <span class="muted">(optional)</span></span>
                        <textarea name="notes" maxlength="300" rows="2" placeholder="Less spicy, ring the bell twice…"></textarea></label>
                    <label class="check"><input type="checkbox" name="save" ${addr.line1 ? '' : 'checked'}> Save as my default address</label>

                    <h2>Payment</h2>
                    <label class="pay-option selected">
                        <input type="radio" name="paymentMethod" value="cod" checked>
                        <span class="pay-icon" aria-hidden="true">💵</span>
                        <span><b>Cash on delivery</b><br><span class="muted small">Pay the rider in cash or UPI when your food arrives.</span></span>
                    </label>
                    <p class="muted small">Online card payments aren't available yet.</p>
                </form>

                <aside class="card summary">
                    <h2>Order summary</h2>
                    <ul class="summary-lines">
                        ${t.lines.map(({ item, qty }) => html`
                            <li>
                                <span>${item.emoji} ${item.name} <span class="muted">× ${qty}</span></span>
                                <b>${money(item.price * qty)}</b>
                            </li>`)}
                    </ul>
                    ${t.unavailable.length ? html`<p class="warn">Some items are sold out. Remove them from your cart to continue.</p>` : ''}
                    <div class="summary-nutrition">${nutritionStrip(t.nutrition, user.goals?.calories)}</div>
                    ${totalsBlock(t)}
                    <button class="btn btn-primary btn-block btn-lg" type="button" data-action="place" ${t.unavailable.length ? 'disabled' : ''}>
                        Place order · ${money(t.total)}
                    </button>
                    <p class="muted small center">Estimated delivery in 30 to 40 minutes.</p>
                </aside>
            </div>`);
    };

    render();

    el.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action="place"]');
        if (!btn) return;
        const form = el.querySelector('[data-role="form"]');
        const v = formValues(form);
        const missing = ['line1', 'city', 'pincode', 'phone'].filter((k) => !String(v[k] || '').trim());
        if (missing.length) {
            form.querySelector(`[name="${missing[0]}"]`).focus();
            toast('Please fill in your address and phone number', 'error');
            return;
        }

        withBusy(btn, async () => {
            const t = cartTotals();
            const { order } = await api('/orders', {
                method: 'POST',
                body: {
                    items: t.lines.map(({ item, qty }) => ({ menuItem: item._id, quantity: qty })),
                    deliveryAddress: { line1: v.line1, city: v.city, pincode: v.pincode },
                    phone: v.phone,
                    notes: v.notes,
                    paymentMethod: 'cod',
                },
            });
            clearCart();

            if (v.save) {
                // The order is placed either way; saving the address is a bonus
                try {
                    await api('/auth/me', {
                        method: 'PATCH',
                        body: { phone: v.phone, address: { line1: v.line1, city: v.city, pincode: v.pincode } },
                    });
                    await refreshUser();
                } catch { /* ignore */ }
            }

            if (Math.abs(order.total - t.total) > 0.01) {
                toast(`Prices were updated. Your total is ${money(order.total)}.`);
            }
            toast(`Order placed! ${num(order.items.length)} item${order.items.length === 1 ? '' : 's'} on the way soon 🎉`, 'success');
            navigate(`#/orders/${order._id}`);
        });
    });

    // Re-render if the cart changes elsewhere (e.g. in the drawer), keeping typed values
    const offCart = on('cart', () => {
        const form = el.querySelector('[data-role="form"]');
        const saved = form ? formValues(form) : null;
        render();
        const newForm = el.querySelector('[data-role="form"]');
        if (saved && newForm) {
            for (const [k, val] of Object.entries(saved)) {
                const input = newForm.querySelector(`[name="${k}"]`);
                if (input && input.type !== 'checkbox' && input.type !== 'radio') input.value = val;
            }
        }
    });
    return offCart;
}
