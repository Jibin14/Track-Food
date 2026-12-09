import { api, qs } from '../api.js';
import { store } from '../store.js';
import {
    html, raw, setHTML, num, fmtTime, fmtDay, ring, progressBar, toast, confirmDialog, openModal,
    formValues, withBusy, localDayRange, startOfDay, addDays, isSameDay, toLocalInput,
    mealForNow, timeZone, MEAL_LABELS, esc,
} from '../ui.js';

const MACROS = ['calories', 'protein', 'carbs', 'fat'];

export async function trackerView(el, { params }) {
    const state = {
        day: startOfDay(params.get('date') ? new Date(`${params.get('date')}T00:00:00`) : new Date()),
        foods: [],
        history: [],
    };
    if (Number.isNaN(state.day.getTime())) state.day = startOfDay(new Date());

    const goals = () => store.user.goals || { calories: 2000, protein: 60, carbs: 250, fat: 70 };

    const loadDay = async () => {
        const { foods } = await api(`/foods${qs({ ...localDayRange(state.day), limit: 100 })}`);
        state.foods = foods;
    };
    const loadHistory = async () => {
        const { history } = await api(`/foods/history${qs({ days: 7, tz: timeZone() })}`);
        state.history = history;
    };

    await Promise.all([loadDay(), loadHistory()]);

    const totals = () => state.foods.reduce((t, f) => {
        for (const k of MACROS) t[k] += f[k] || 0;
        return t;
    }, { calories: 0, protein: 0, carbs: 0, fat: 0 });

    const weekChart = () => {
        const g = goals().calories || 0;
        const data = state.history;
        const max = Math.max(g * 1.15, ...data.map((d) => d.calories), 1);
        const W = 560; const H = 200; const pad = { t: 16, r: 8, b: 30, l: 8 };
        const innerH = H - pad.t - pad.b;
        const slot = (W - pad.l - pad.r) / data.length;
        const barW = Math.min(slot * 0.56, 46);
        const y = (v) => pad.t + innerH - (v / max) * innerH;
        const todayKey = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

        let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Calories per day for the last 7 days">`;
        data.forEach((d, i) => {
            const x = pad.l + slot * i + (slot - barW) / 2;
            const h = Math.max(pad.t + innerH - y(d.calories), d.calories > 0 ? 3 : 0);
            const cls = d.calories > g && g > 0 ? 'col over' : d.date === todayKey ? 'col col-now' : 'col';
            const label = new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
            svg += `<g><title>${esc(fmtDay(`${d.date}T12:00:00`))}: ${num(d.calories)} kcal</title>`;
            svg += `<rect class="${cls}" x="${x}" y="${pad.t + innerH - h}" width="${barW}" height="${h}" rx="6"/>`;
            if (d.calories > 0) svg += `<text class="col-value" x="${x + barW / 2}" y="${pad.t + innerH - h - 5}" text-anchor="middle">${num(d.calories)}</text>`;
            svg += `<text class="axis ${d.date === todayKey ? 'axis-today' : ''}" x="${x + barW / 2}" y="${H - 10}" text-anchor="middle">${esc(label)}</text></g>`;
        });
        if (g > 0) {
            svg += `<line class="goal-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(g)}" y2="${y(g)}"/>`;
            svg += `<text class="goal-label" x="${W - pad.r}" y="${y(g) - 5}" text-anchor="end">Goal ${num(g)}</text>`;
        }
        svg += '</svg>';

        const logged = data.filter((d) => d.entries > 0);
        const avg = logged.length ? logged.reduce((s, d) => s + d.calories, 0) / logged.length : 0;
        const onTarget = logged.filter((d) => d.calories <= g).length;
        return html`
            ${raw(svg)}
            <div class="week-stats">
                <div><b>${num(avg)}</b><span>avg kcal on logged days</span></div>
                <div><b>${logged.length}/7</b><span>days logged</span></div>
                <div><b>${onTarget}</b><span>days within goal</span></div>
            </div>`;
    };

    const entryRow = (f) => html`
        <li class="entry">
            <div class="entry-main">
                <b>${f.name}</b>
                <span class="muted small">${fmtTime(f.eatenAt)}${f.order ? ' · from an order' : ''} · P ${num(f.protein)}g · C ${num(f.carbs)}g · F ${num(f.fat)}g</span>
            </div>
            <span class="entry-kcal"><b>${num(f.calories)}</b> kcal</span>
            <div class="entry-actions">
                <button class="icon-btn" type="button" data-action="edit" data-id="${f._id}" aria-label="Edit ${f.name}">✎</button>
                <button class="icon-btn" type="button" data-action="delete" data-id="${f._id}" aria-label="Delete ${f.name}">🗑</button>
            </div>
        </li>`;

    const render = () => {
        const t = totals();
        const g = goals();
        const remaining = g.calories - t.calories;
        const isToday = isSameDay(state.day, new Date());
        const byMeal = Object.fromEntries(store.config.mealTypes.map((m) => [m, state.foods.filter((f) => f.mealType === m)]));

        setHTML(el, html`
            <div class="page-head page-head-row">
                <div>
                    <h1>Food tracker</h1>
                    <p class="muted">Log what you eat and see how it adds up.</p>
                </div>
                <button class="btn btn-primary" type="button" data-action="add">+ Add food</button>
            </div>

            <div class="day-nav card">
                <button class="icon-btn" type="button" data-action="prev" aria-label="Previous day">‹</button>
                <div class="day-label">
                    <b>${isToday ? 'Today' : isSameDay(state.day, addDays(new Date(), -1)) ? 'Yesterday' : fmtDay(state.day)}</b>
                    <span class="muted small">${state.day.toLocaleDateString(undefined, { dateStyle: 'full' })}</span>
                </div>
                <button class="icon-btn" type="button" data-action="next" aria-label="Next day" ${isToday ? 'disabled' : ''}>›</button>
                ${isToday ? '' : html`<button class="btn btn-ghost btn-sm" type="button" data-action="today">Today</button>`}
            </div>

            <div class="tracker-grid">
                <section class="card day-summary">
                    ${ring(t.calories, g.calories, {
                        size: 168, stroke: 14,
                        label: num(Math.abs(remaining)),
                        sub: remaining >= 0 ? 'kcal left' : 'kcal over',
                    })}
                    <div class="day-summary-side">
                        <div class="kcal-line"><b>${num(t.calories)}</b> eaten <span class="muted">/ ${num(g.calories)} goal</span></div>
                        ${progressBar(t.protein, g.protein, { label: 'Protein', cls: 'p' })}
                        ${progressBar(t.carbs, g.carbs, { label: 'Carbs', cls: 'c' })}
                        ${progressBar(t.fat, g.fat, { label: 'Fat', cls: 'f' })}
                        <a href="#/profile" class="link small">Change goals →</a>
                    </div>
                </section>

                <section class="card">
                    <h2>Last 7 days</h2>
                    ${weekChart()}
                </section>
            </div>

            <div class="meals">
                ${store.config.mealTypes.map((m) => {
                    const list = byMeal[m];
                    const kcal = list.reduce((s, f) => s + f.calories, 0);
                    return html`
                        <section class="card meal">
                            <div class="meal-head">
                                <h2>${MEAL_LABELS[m]}</h2>
                                <span class="muted">${num(kcal)} kcal</span>
                                <button class="btn btn-ghost btn-sm" type="button" data-action="add" data-meal="${m}">+ Add</button>
                            </div>
                            ${list.length ? html`<ul class="entries">${list.map(entryRow)}</ul>` : html`<p class="muted small meal-empty">Nothing logged yet.</p>`}
                        </section>`;
                })}
            </div>

            ${state.foods.length === 0 && isToday ? html`
                <div class="card tip">
                    <span aria-hidden="true">💡</span>
                    <p>Tip: after an order arrives, open it from <a href="#/orders">My orders</a> and press <b>Log to my diary</b>. Every item is added with its nutrition.</p>
                </div>` : ''}
        `);
    };

    const refresh = async () => {
        await Promise.all([loadDay(), loadHistory()]);
        if (el.isConnected) render();
    };

    const openForm = (food, mealType) => {
        const editing = Boolean(food);
        const defaultTime = isSameDay(state.day, new Date()) ? new Date() : new Date(state.day.getTime() + 13 * 3600 * 1000);
        const v = food || { name: '', calories: '', protein: '', carbs: '', fat: '', mealType: mealType || mealForNow(), eatenAt: defaultTime };

        openModal({
            title: editing ? 'Edit food' : 'Add food',
            body: html`
                <form class="form" data-role="food-form" novalidate>
                    ${editing ? '' : html`
                        <label><span>Quick fill from our menu <span class="muted">(optional)</span></span>
                            <select data-role="quick">
                                <option value="">Choose a dish…</option>
                                ${store.config.categories.map((c) => {
                                    const items = store.menu.filter((i) => i.category === c);
                                    return items.length ? html`<optgroup label="${c}">${items.map((i) => html`<option value="${i._id}">${i.emoji} ${i.name} · ${num(i.calories)} kcal</option>`)}</optgroup>` : '';
                                })}
                            </select>
                        </label>`}
                    <label>Food<input name="name" maxlength="100" required value="${v.name}" placeholder="e.g. Oats with banana"></label>
                    <div class="form-row">
                        <label>Meal
                            <select name="mealType">
                                ${store.config.mealTypes.map((m) => html`<option value="${m}" ${m === v.mealType ? 'selected' : ''}>${MEAL_LABELS[m]}</option>`)}
                            </select>
                        </label>
                        <label>When<input type="datetime-local" name="eatenAt" required value="${toLocalInput(new Date(v.eatenAt))}"></label>
                    </div>
                    <div class="form-row four">
                        <label>Calories<input type="number" name="calories" min="0" step="1" required value="${v.calories}" inputmode="numeric"></label>
                        <label>Protein (g)<input type="number" name="protein" min="0" step="0.1" value="${v.protein}" inputmode="decimal"></label>
                        <label>Carbs (g)<input type="number" name="carbs" min="0" step="0.1" value="${v.carbs}" inputmode="decimal"></label>
                        <label>Fat (g)<input type="number" name="fat" min="0" step="0.1" value="${v.fat}" inputmode="decimal"></label>
                    </div>
                    <div class="form-actions">
                        <button class="btn btn-ghost" type="button" data-close>Cancel</button>
                        <button class="btn btn-primary" type="submit">${editing ? 'Save changes' : 'Add to diary'}</button>
                    </div>
                </form>`,
            onMount: (modal, close) => {
                const form = modal.querySelector('[data-role="food-form"]');
                modal.querySelector('[data-role="quick"]')?.addEventListener('change', (e) => {
                    const item = store.menu.find((i) => i._id === e.target.value);
                    if (!item) return;
                    const field = (n) => form.querySelector(`[name="${n}"]`);
                    field('name').value = item.name;
                    for (const k of MACROS) field(k).value = item[k];
                });
                form.addEventListener('submit', (e) => {
                    e.preventDefault();
                    const d = formValues(form);
                    if (!d.name.trim()) return toast('Please enter what you ate', 'error');
                    if (d.calories === '' || Number(d.calories) < 0) return toast('Please enter the calories', 'error');
                    const when = new Date(d.eatenAt);
                    if (Number.isNaN(when.getTime())) return toast('Please pick when you ate it', 'error');
                    const body = {
                        name: d.name.trim(),
                        mealType: d.mealType,
                        eatenAt: when.toISOString(),
                        calories: Number(d.calories),
                        protein: Number(d.protein || 0),
                        carbs: Number(d.carbs || 0),
                        fat: Number(d.fat || 0),
                    };
                    withBusy(form.querySelector('[type="submit"]'), async () => {
                        if (editing) await api(`/foods/${food._id}`, { method: 'PATCH', body });
                        else await api('/foods', { method: 'POST', body });
                        close();
                        toast(editing ? 'Entry updated' : `${body.name} added`, 'success');
                        // Jump to the day the entry belongs to
                        state.day = startOfDay(when);
                        await refresh();
                    });
                });
            },
        });
    };

    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id, meal } = btn.dataset;
        const go = async (day) => {
            state.day = startOfDay(day);
            await withBusy(null, async () => { await loadDay(); if (el.isConnected) render(); });
        };
        if (action === 'prev') go(addDays(state.day, -1));
        if (action === 'next') go(addDays(state.day, 1));
        if (action === 'today') go(new Date());
        if (action === 'add') openForm(null, meal);
        if (action === 'edit') openForm(state.foods.find((f) => f._id === id));
        if (action === 'delete') {
            const f = state.foods.find((x) => x._id === id);
            if (!(await confirmDialog(`Delete “${f?.name}” from your diary?`, { confirmText: 'Delete', danger: true }))) return;
            await withBusy(null, async () => {
                await api(`/foods/${id}`, { method: 'DELETE' });
                toast('Entry deleted');
                await refresh();
            });
        }
    });

    render();
}
