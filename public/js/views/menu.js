import { store, on, loadMenu, loadToday, addToCart, setCartQty, cartQty } from '../store.js';
import { html, setHTML, money, num, ring, emptyState, toast, TAG_LABELS } from '../ui.js';

const SORTS = {
    recommended: { label: 'Recommended' },
    'price-asc': { label: 'Price: low to high', fn: (a, b) => a.price - b.price },
    'price-desc': { label: 'Price: high to low', fn: (a, b) => b.price - a.price },
    'cal-asc': { label: 'Calories: lowest first', fn: (a, b) => a.calories - b.calories },
    'protein-desc': { label: 'Protein: highest first', fn: (a, b) => b.protein - a.protein },
};

const FILTERS = [
    ['veg', TAG_LABELS.veg, (i) => i.tags.includes('veg')],
    ['vegan', TAG_LABELS.vegan, (i) => i.tags.includes('vegan')],
    ['high-protein', TAG_LABELS['high-protein'], (i) => i.tags.includes('high-protein')],
    ['gluten-free', TAG_LABELS['gluten-free'], (i) => i.tags.includes('gluten-free')],
    ['spicy', TAG_LABELS.spicy, (i) => i.tags.includes('spicy')],
    ['light', '🪶 Under 500 kcal', (i) => i.calories < 500],
];

// Each category gets its own tint for the emoji tile
const CATEGORY_HUES = { Starters: 28, Bowls: 140, 'Burgers & Wraps': 38, Pizza: 8, Mains: 20, Desserts: 330, Drinks: 195 };

export async function menuView(el) {
    if (!store.menu.length) await loadMenu();

    const state = { q: '', category: 'All', filters: new Set(), sort: 'recommended', today: null };

    const categories = ['All', ...store.config.categories.filter((c) => store.menu.some((m) => m.category === c))];

    setHTML(el, html`
        <section class="hero">
            <div class="hero-copy">
                <p class="eyebrow">Fresh from our kitchen</p>
                <h1>Order food you love.<br><span class="accent">See how it fits your day.</span></h1>
                <p class="lead">Every dish shows its calories and macros. Order in a few taps, track delivery live, and log your meal to your food diary in one click.</p>
            </div>
            <div class="hero-card" data-role="today">
                ${store.user ? html`<div class="loading small"><span class="spinner" aria-hidden="true"></span></div>` : html`
                    <div class="hero-pitch">
                        <div class="hero-pitch-emoji" aria-hidden="true">📊</div>
                        <h3>Track while you order</h3>
                        <p>Create a free account to set calorie goals and see which dishes fit your day.</p>
                        <a class="btn btn-primary" href="#/register">Create account</a>
                    </div>`}
            </div>
        </section>

        <section class="toolbar" aria-label="Filter the menu">
            <div class="search">
                <span aria-hidden="true">🔎</span>
                <input type="search" placeholder="Search dishes, e.g. paneer, bowl, coffee" data-role="search" aria-label="Search the menu">
            </div>
            <label class="sort">
                <span class="sr-only">Sort by</span>
                <select data-role="sort">
                    ${Object.entries(SORTS).map(([k, s]) => html`<option value="${k}">${s.label}</option>`)}
                </select>
            </label>
            <div class="chips" role="group" aria-label="Category" data-role="categories">
                ${categories.map((c) => html`<button type="button" class="chip ${c === 'All' ? 'active' : ''}" data-category="${c}" aria-pressed="${c === 'All'}">${c}</button>`)}
            </div>
            <div class="chips chips-filters" role="group" aria-label="Dietary filters" data-role="filters">
                ${FILTERS.map(([k, label]) => html`<button type="button" class="chip chip-outline" data-filter="${k}" aria-pressed="false">${label}</button>`)}
                ${store.user ? html`<button type="button" class="chip chip-outline chip-fits" data-filter="fits" aria-pressed="false">✅ Fits my day</button>` : ''}
            </div>
        </section>

        <div data-role="results" aria-live="polite"></div>
    `);

    const results = el.querySelector('[data-role="results"]');

    const visibleItems = () => {
        const q = state.q.trim().toLowerCase();
        let items = store.menu.filter((i) =>
            (state.category === 'All' || i.category === state.category) &&
            (!q || `${i.name} ${i.description} ${i.category} ${i.tags.join(' ')}`.toLowerCase().includes(q)));
        for (const [k, , fn] of FILTERS) if (state.filters.has(k)) items = items.filter(fn);
        if (state.filters.has('fits') && state.today) items = items.filter((i) => i.calories <= state.today.remaining);
        const sort = SORTS[state.sort].fn;
        if (sort) items = [...items].sort(sort);
        else items = [...items].sort((a, b) => (b.popular - a.popular) || (b.available - a.available));
        return items;
    };

    const card = (i) => {
        const qty = cartQty(i._id);
        const fits = state.today && i.calories <= state.today.remaining;
        return html`
            <article class="dish ${i.available ? '' : 'soldout'}">
                <div class="dish-art" style="--hue:${CATEGORY_HUES[i.category] ?? 30}" aria-hidden="true">
                    <span>${i.emoji}</span>
                    ${i.popular ? html`<span class="ribbon">★ Popular</span>` : ''}
                </div>
                <div class="dish-body">
                    <div class="dish-head">
                        <h3>${i.name}</h3>
                        <span class="price">${money(i.price)}</span>
                    </div>
                    <p class="dish-desc">${i.description}</p>
                    <div class="tags">${i.tags.map((t) => html`<span class="tag">${TAG_LABELS[t] || t}</span>`)}</div>
                    <div class="macros" aria-label="Nutrition per serving">
                        <span class="kcal"><b>${num(i.calories)}</b> kcal</span>
                        <span>P <b>${num(i.protein)}</b>g</span>
                        <span>C <b>${num(i.carbs)}</b>g</span>
                        <span>F <b>${num(i.fat)}</b>g</span>
                    </div>
                    <div class="dish-foot">
                        ${state.today
                            ? html`<span class="fit ${fits ? 'yes' : 'no'}">${fits ? '✓ Fits your day' : `Over by ${num(i.calories - state.today.remaining)} kcal`}</span>`
                            : html`<span></span>`}
                        ${!i.available
                            ? html`<span class="badge badge-muted">Sold out</span>`
                            : qty
                                ? html`
                                    <div class="stepper stepper-brand" role="group" aria-label="Quantity of ${i.name}">
                                        <button type="button" data-action="dec" data-id="${i._id}" aria-label="One less">−</button>
                                        <span>${qty}</span>
                                        <button type="button" data-action="inc" data-id="${i._id}" aria-label="One more"
                                            ${qty >= store.config.maxQtyPerItem ? 'disabled' : ''}>+</button>
                                    </div>`
                                : html`<button class="btn btn-primary btn-sm" type="button" data-action="add" data-id="${i._id}">Add +</button>`}
                    </div>
                </div>
            </article>`;
    };

    const renderResults = () => {
        const items = visibleItems();
        if (!items.length) {
            setHTML(results, emptyState('🍽️', 'No dishes match', 'Try a different search or clear some filters.',
                html`<button class="btn btn-ghost" type="button" data-action="reset">Clear filters</button>`));
            return;
        }
        // With no search / sort, group by category like a real menu
        const grouped = state.sort === 'recommended' && !state.q.trim() && state.category === 'All';
        if (grouped) {
            setHTML(results, html`${store.config.categories
                .map((c) => [c, items.filter((i) => i.category === c)])
                .filter(([, list]) => list.length)
                .map(([c, list]) => html`
                    <section class="menu-section">
                        <h2>${c} <span class="count">${list.length}</span></h2>
                        <div class="dish-grid">${list.map(card)}</div>
                    </section>`)}`);
        } else {
            setHTML(results, html`
                <p class="muted result-count">${items.length} dish${items.length === 1 ? '' : 'es'}</p>
                <div class="dish-grid">${items.map(card)}</div>`);
        }
    };

    const renderToday = () => {
        const box = el.querySelector('[data-role="today"]');
        if (!store.user || !box) return;
        if (!state.today) {
            setHTML(box, html`<p class="muted">Could not load today's numbers.</p>`);
            return;
        }
        const { totals, goals, remaining } = state.today;
        setHTML(box, html`
            <div class="today">
                ${ring(totals.calories, goals.calories, { size: 120, stroke: 11, label: num(remaining), sub: 'kcal left' })}
                <div class="today-text">
                    <p class="eyebrow">Today so far</p>
                    <p><b>${num(totals.calories)}</b> of ${num(goals.calories)} kcal</p>
                    <p class="muted small">P ${num(totals.protein)}g · C ${num(totals.carbs)}g · F ${num(totals.fat)}g</p>
                    <a href="#/tracker" class="link">Open food tracker →</a>
                </div>
            </div>`);
    };

    // ---- Events ----
    let searchTimer;
    el.querySelector('[data-role="search"]').addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { state.q = e.target.value; renderResults(); }, 120);
    });
    el.querySelector('[data-role="sort"]').addEventListener('change', (e) => { state.sort = e.target.value; renderResults(); });

    el.addEventListener('click', (e) => {
        const cat = e.target.closest('[data-category]');
        if (cat) {
            state.category = cat.dataset.category;
            el.querySelectorAll('[data-category]').forEach((b) => {
                const on = b === cat;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on);
            });
            renderResults();
            return;
        }
        const filter = e.target.closest('[data-filter]');
        if (filter) {
            const k = filter.dataset.filter;
            if (state.filters.has(k)) state.filters.delete(k); else state.filters.add(k);
            filter.classList.toggle('active', state.filters.has(k));
            filter.setAttribute('aria-pressed', state.filters.has(k));
            renderResults();
            return;
        }
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'add') {
            addToCart(id);
            const item = store.menu.find((m) => m._id === id);
            toast(`${item?.emoji ?? ''} ${item?.name ?? 'Item'} added to cart`, 'success');
        }
        if (action === 'inc') addToCart(id);
        if (action === 'dec') setCartQty(id, cartQty(id) - 1);
        if (action === 'reset') {
            state.q = ''; state.category = 'All'; state.filters.clear(); state.sort = 'recommended';
            el.querySelector('[data-role="search"]').value = '';
            el.querySelector('[data-role="sort"]').value = 'recommended';
            el.querySelectorAll('.chip').forEach((b) => {
                const on = b.dataset.category === 'All';
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on);
            });
            renderResults();
        }
    });

    renderResults();

    if (store.user) {
        loadToday()
            .then((t) => { state.today = t; })
            .catch(() => { state.today = null; })
            .finally(() => { if (el.isConnected) { renderToday(); renderResults(); } });
    }

    // Keep buttons in sync with the cart (including changes made in the drawer)
    const offCart = on('cart', renderResults);
    const offMenu = on('menu', renderResults);
    return () => { offCart(); offMenu(); clearTimeout(searchTimer); };
}

