// App-wide state: config, logged-in user, menu and the cart (kept in localStorage).
import { api, qs } from './api.js';
import { localDayRange } from './ui.js';

const CART_KEY = 'trackfood.cart.v1';

export const store = {
    config: null,
    user: null,
    menu: [],
    menuError: null,
    cart: loadCart(), // { menuItemId: quantity }
};

// ---- Tiny event bus --------------------------------------------------------
const listeners = new Map();
export const on = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
};
export const emit = (event, payload) => listeners.get(event)?.forEach((fn) => fn(payload));

// Keep tabs in sync when the cart changes in another tab
window.addEventListener('storage', (e) => {
    if (e.key === CART_KEY) {
        store.cart = loadCart();
        emit('cart');
    }
});

// ---- User ------------------------------------------------------------------
export const setUser = (user) => {
    store.user = user;
    emit('user');
};

export async function refreshUser() {
    try {
        const { user } = await api('/auth/me');
        setUser(user);
    } catch (err) {
        if (err.status === 401) setUser(null);
        else throw err;
    }
    return store.user;
}

// ---- Menu ------------------------------------------------------------------
export async function loadMenu() {
    try {
        const { items } = await api('/menu');
        store.menu = items;
        store.menuError = null;
        pruneCart();
        emit('menu');
    } catch (err) {
        store.menuError = err;
        throw err;
    }
    return store.menu;
}

export const menuItem = (id) => store.menu.find((m) => m._id === id);

// ---- Cart ------------------------------------------------------------------
function loadCart() {
    try {
        const c = JSON.parse(localStorage.getItem(CART_KEY));
        if (!c || typeof c !== 'object' || Array.isArray(c)) return {};
        return Object.fromEntries(
            Object.entries(c).filter(([id, q]) => /^[a-f0-9]{24}$/.test(id) && Number.isInteger(q) && q > 0)
        );
    } catch {
        return {};
    }
}

function saveCart() {
    localStorage.setItem(CART_KEY, JSON.stringify(store.cart));
    emit('cart');
}

const maxQty = () => store.config?.maxQtyPerItem || 20;

export const cartQty = (id) => store.cart[id] || 0;

export function setCartQty(id, qty) {
    const q = Math.min(Math.max(Math.floor(qty), 0), maxQty());
    if (q <= 0) delete store.cart[id];
    else store.cart[id] = q;
    saveCart();
}

export const addToCart = (id, n = 1) => setCartQty(id, cartQty(id) + n);

export function clearCart() {
    store.cart = {};
    saveCart();
}

// Drop items that were removed from the menu
function pruneCart() {
    const ids = new Set(store.menu.map((m) => m._id));
    let changed = false;
    for (const id of Object.keys(store.cart)) {
        if (!ids.has(id)) { delete store.cart[id]; changed = true; }
    }
    if (changed) saveCart();
}

export const cartLines = () =>
    Object.entries(store.cart)
        .map(([id, qty]) => ({ item: menuItem(id), qty }))
        .filter((l) => l.item);

export const cartCount = () => cartLines().reduce((n, l) => n + l.qty, 0);

const round2 = (n) => Math.round(n * 100) / 100;

// Mirrors utils/pricing.js on the server (the server's numbers are what is charged)
export function cartTotals() {
    const c = store.config;
    const lines = cartLines();
    const subtotal = round2(lines.reduce((s, l) => s + l.item.price * l.qty, 0));
    const deliveryFee = subtotal === 0 || subtotal >= c.freeDeliveryMin ? 0 : c.deliveryFee;
    const tax = round2(subtotal * c.taxRate);
    const nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    for (const l of lines) for (const k of Object.keys(nutrition)) nutrition[k] += (l.item[k] || 0) * l.qty;
    return {
        lines,
        subtotal,
        deliveryFee,
        tax,
        total: round2(subtotal + deliveryFee + tax),
        nutrition,
        unavailable: lines.filter((l) => !l.item.available),
        toFreeDelivery: subtotal > 0 && subtotal < c.freeDeliveryMin ? round2(c.freeDeliveryMin - subtotal) : 0,
    };
}

// ---- Today's nutrition (for "fits your day" hints) -------------------------
export async function loadToday() {
    if (!store.user) return null;
    const { totals } = await api(`/foods/summary${qs(localDayRange(new Date()))}`);
    const goals = store.user.goals || {};
    return { totals, goals, remaining: Math.max((goals.calories || 0) - totals.calories, 0) };
}
