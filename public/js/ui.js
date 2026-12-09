// Small UI toolkit: safe HTML templating, formatting, toasts and modals.

// ---- Safe templating -------------------------------------------------------
// html`...` escapes every interpolated value unless it is itself html`...` or raw().
class SafeHTML {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

const renderValue = (v) => {
    if (v === null || v === undefined || v === false) return '';
    if (Array.isArray(v)) return v.map(renderValue).join('');
    if (v instanceof SafeHTML) return v.s;
    return esc(v);
};

export const html = (strings, ...values) =>
    new SafeHTML(strings.reduce((out, s, i) => out + s + (i < values.length ? renderValue(values[i]) : ''), ''));

// Only for markup we built ourselves (e.g. SVG strings with numbers)
export const raw = (s) => new SafeHTML(String(s));

export const setHTML = (el, content) => { el.innerHTML = String(content); };

// ---- Formatting ------------------------------------------------------------
let currency = 'INR';
export const setCurrency = (c) => { currency = c || 'INR'; };

export const money = (n) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n || 0);

export const num = (n, digits = 0) =>
    Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });

export const fmtDateTime = (d) =>
    new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const fmtTime = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const fmtDay = (d) =>
    new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export const shortId = (id) => `#${String(id).slice(-6).toUpperCase()}`;

export const titleCase = (s) => String(s).replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const STATUS_LABELS = {
    placed: 'Placed',
    preparing: 'Preparing',
    out_for_delivery: 'Out for delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
};
export const statusLabel = (s) => STATUS_LABELS[s] || titleCase(s);
export const statusBadge = (s) => html`<span class="badge status-${s}">${statusLabel(s)}</span>`;

export const TAG_LABELS = {
    veg: '🌱 Veg',
    vegan: '🌿 Vegan',
    spicy: '🌶️ Spicy',
    'high-protein': '💪 High protein',
    'gluten-free': '🌾 Gluten free',
};

export const MEAL_LABELS = { breakfast: '🌅 Breakfast', lunch: '☀️ Lunch', dinner: '🌙 Dinner', snack: '🍎 Snacks' };

// ---- Dates -----------------------------------------------------------------
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const isSameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();

// The user's local day, as the ISO range the API's from/to filters expect
export const localDayRange = (d) => {
    const start = startOfDay(d);
    const end = addDays(start, 1);
    return { from: start.toISOString(), to: new Date(end.getTime() - 1).toISOString() };
};

// Value for <input type="datetime-local">, in local time
export const toLocalInput = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const mealForNow = () => {
    const h = new Date().getHours();
    if (h < 11) return 'breakfast';
    if (h < 16) return 'lunch';
    if (h < 19) return 'snack';
    return 'dinner';
};

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// ---- Toasts ----------------------------------------------------------------
export function toast(message, type = 'info') {
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => el.remove(), 300);
    }, type === 'error' ? 5000 : 3200);
}

// ---- Modals ----------------------------------------------------------------
// openModal({ title, body, onMount(el, close) }) -> close()
export function openModal({ title, body, size = '', onMount }) {
    const root = document.getElementById('modalRoot');
    const lastFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    setHTML(wrap, html`
        <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
            <div class="modal-head">
                <h2 id="modalTitle">${title}</h2>
                <button class="icon-btn" type="button" data-close aria-label="Close">✕</button>
            </div>
            <div class="modal-body">${body}</div>
        </div>`);
    root.appendChild(wrap);
    document.body.classList.add('no-scroll');

    const close = () => {
        document.removeEventListener('keydown', onKey);
        wrap.classList.remove('show');
        setTimeout(() => {
            wrap.remove();
            if (!root.children.length) document.body.classList.remove('no-scroll');
        }, 180);
        lastFocus?.focus?.();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
        if (e.target === wrap || e.target.closest('[data-close]')) close();
    });

    requestAnimationFrame(() => wrap.classList.add('show'));
    onMount?.(wrap.querySelector('.modal'), close);
    wrap.querySelector('input, select, textarea, button:not([data-close])')?.focus();
    return close;
}

export const confirmDialog = (message, { confirmText = 'Confirm', danger = false } = {}) =>
    new Promise((resolve) => {
        let answered = false;
        const close = openModal({
            title: 'Are you sure?',
            size: 'modal-sm',
            body: html`
                <p>${message}</p>
                <div class="form-actions">
                    <button class="btn btn-ghost" type="button" data-answer="no">Keep it</button>
                    <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-answer="yes">${confirmText}</button>
                </div>`,
            onMount: (el) => {
                el.addEventListener('click', (e) => {
                    const b = e.target.closest('[data-answer]');
                    if (!b) return;
                    answered = true;
                    resolve(b.dataset.answer === 'yes');
                    close();
                });
            },
        });
        // Closing with ✕ / Esc / backdrop counts as "no"
        const observer = new MutationObserver(() => {
            if (!answered && !document.querySelector('.modal-wrap')) { resolve(false); observer.disconnect(); }
        });
        observer.observe(document.getElementById('modalRoot'), { childList: true });
    });

// ---- Forms / buttons -------------------------------------------------------
export const formValues = (form) => Object.fromEntries(new FormData(form).entries());

// Disables the button and shows a spinner while fn runs; reports errors as toasts.
export async function withBusy(button, fn) {
    if (button?.disabled) return undefined;
    const label = button?.innerHTML;
    if (button) {
        button.disabled = true;
        button.innerHTML = '<span class="spinner spinner-sm" aria-hidden="true"></span> Working…';
    }
    try {
        return await fn();
    } catch (err) {
        toast(err.message || 'Something went wrong', 'error');
        return undefined;
    } finally {
        if (button && button.isConnected) {
            button.disabled = false;
            button.innerHTML = label;
        }
    }
}

// ---- Shared pieces ---------------------------------------------------------
// Circular progress ring as an SVG string
export function ring(value, goal, { size = 140, stroke = 12, label = '', sub = '' } = {}) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const pct = goal > 0 ? value / goal : 0;
    const shown = Math.min(pct, 1);
    const over = pct > 1;
    return html`
        <div class="ring ${over ? 'ring-over' : ''}" style="width:${size}px;height:${size}px">
            ${raw(`<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
                <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-track" stroke-width="${stroke}" fill="none"/>
                <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-value" stroke-width="${stroke}" fill="none"
                    stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - shown)}"
                    transform="rotate(-90 ${size / 2} ${size / 2})"/>
            </svg>`)}
            <div class="ring-text">
                <strong>${label}</strong>
                <span>${sub}</span>
            </div>
        </div>`;
}

export function progressBar(value, goal, { label, unit = 'g', cls = '' } = {}) {
    const pct = goal > 0 ? Math.min((value / goal) * 100, 100) : 0;
    const over = goal > 0 && value > goal;
    return html`
        <div class="macro ${cls} ${over ? 'over' : ''}">
            <div class="macro-head">
                <span>${label}</span>
                <span><b>${num(value)}</b> / ${num(goal)}${unit}</span>
            </div>
            <div class="bar"><span style="width:${pct.toFixed(1)}%"></span></div>
        </div>`;
}

export const emptyState = (emoji, title, text, action = '') => html`
    <div class="empty">
        <div class="empty-emoji" aria-hidden="true">${emoji}</div>
        <h3>${title}</h3>
        <p>${text}</p>
        ${action}
    </div>`;
