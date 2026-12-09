import { api } from '../api.js';
import { store, setUser } from '../store.js';
import { html, setHTML, toast, formValues, withBusy } from '../ui.js';

const PRESETS = {
    maintain: { label: '⚖️ Maintain', calories: 2000, protein: 60, carbs: 250, fat: 70 },
    lose: { label: '🔥 Lose weight', calories: 1600, protein: 100, carbs: 160, fat: 55 },
    gain: { label: '💪 Build muscle', calories: 2600, protein: 140, carbs: 320, fat: 80 },
};

export async function profileView(el, { navigate }) {
    const render = () => {
        const u = store.user;
        const a = u.address || {};
        const g = u.goals || {};
        // Delivery partners don't order food, so no nutrition goals or delivery address for them
        const rider = u.role === 'delivery';
        setHTML(el, html`
            <div class="page-head"><h1>${rider ? 'Profile' : 'Profile & goals'}</h1><p class="muted">${u.email}${u.role === 'admin' ? ' · Admin' : rider ? ' · Delivery partner' : ''}</p></div>
            <div class="profile-grid">
                ${rider ? '' : html`<form class="card form" data-form="goals" novalidate>
                    <h2>Daily nutrition goals</h2>
                    <p class="muted small">Used by the food tracker and the “fits my day” hints on the menu.</p>
                    <div class="chips" role="group" aria-label="Presets">
                        ${Object.entries(PRESETS).map(([k, p]) => html`<button type="button" class="chip chip-outline" data-preset="${k}">${p.label}</button>`)}
                    </div>
                    <div class="form-row">
                        <label>Calories (kcal)<input type="number" name="calories" min="0" max="10000" step="10" value="${g.calories}" required></label>
                        <label>Protein (g)<input type="number" name="protein" min="0" max="500" value="${g.protein}" required></label>
                    </div>
                    <div class="form-row">
                        <label>Carbs (g)<input type="number" name="carbs" min="0" max="1000" value="${g.carbs}" required></label>
                        <label>Fat (g)<input type="number" name="fat" min="0" max="500" value="${g.fat}" required></label>
                    </div>
                    <div class="form-actions"><button class="btn btn-primary" type="submit">Save goals</button></div>
                </form>`}

                <form class="card form" data-form="details" novalidate>
                    <h2>Your details</h2>
                    <label>Name<input name="name" maxlength="50" required value="${u.name}" autocomplete="name"></label>
                    <label>Phone<input name="phone" type="tel" maxlength="16" value="${u.phone || ''}" autocomplete="tel">
                        ${rider ? html`<span class="hint">Customers see this number so they can call you.</span>` : ''}</label>
                    ${rider ? '' : html`<label>Default delivery address<input name="line1" maxlength="200" value="${a.line1 || ''}" autocomplete="street-address"></label>
                    <div class="form-row">
                        <label>City<input name="city" maxlength="60" value="${a.city || ''}" autocomplete="address-level2"></label>
                        <label>PIN code<input name="pincode" maxlength="10" value="${a.pincode || ''}" autocomplete="postal-code"></label>
                    </div>`}
                    <div class="form-actions"><button class="btn btn-primary" type="submit">Save details</button></div>
                </form>

                <form class="card form" data-form="password" novalidate>
                    <h2>Change password</h2>
                    <label>Current password<input type="password" name="currentPassword" autocomplete="current-password" required></label>
                    <label>New password<input type="password" name="newPassword" minlength="8" autocomplete="new-password" required>
                        <span class="hint">At least 8 characters.</span></label>
                    <div class="form-actions"><button class="btn btn-primary" type="submit">Update password</button></div>
                </form>

                <div class="card">
                    <h2>Session</h2>
                    <p class="muted small">${rider ? "Log out of TrackFood on this device. You'll go offline and your login hours stop." : 'Log out of TrackFood on this device.'}</p>
                    <button class="btn btn-danger-ghost" type="button" data-action="logout">Log out</button>
                </div>
            </div>`);
    };

    render();

    el.addEventListener('click', async (e) => {
        const preset = e.target.closest('[data-preset]');
        if (preset) {
            const p = PRESETS[preset.dataset.preset];
            const form = el.querySelector('[data-form="goals"]');
            for (const k of ['calories', 'protein', 'carbs', 'fat']) form.querySelector(`[name="${k}"]`).value = p[k];
            toast(`${p.label} preset filled in. Press Save goals to keep it.`);
            return;
        }
        if (e.target.closest('[data-action="logout"]')) {
            try { await api('/auth/logout', { method: 'POST' }); } finally {
                setUser(null);
                toast('You are logged out');
                navigate('#/');
            }
        }
    });

    el.addEventListener('submit', (e) => {
        e.preventDefault();
        const form = e.target;
        const v = formValues(form);
        const button = form.querySelector('[type="submit"]');

        if (form.dataset.form === 'goals') {
            const goals = Object.fromEntries(['calories', 'protein', 'carbs', 'fat'].map((k) => [k, Number(v[k])]));
            if (Object.values(goals).some((n) => !Number.isFinite(n) || n < 0)) return toast('Goals must be positive numbers', 'error');
            withBusy(button, async () => {
                const { user } = await api('/auth/me', { method: 'PATCH', body: { goals } });
                setUser(user);
                toast('Goals saved', 'success');
            });
        }

        if (form.dataset.form === 'details') {
            if (!v.name.trim()) return toast('Please enter your name', 'error');
            withBusy(button, async () => {
                const { user } = await api('/auth/me', {
                    method: 'PATCH',
                    body: { name: v.name, phone: v.phone, ...(v.line1 === undefined ? {} : { address: { line1: v.line1, city: v.city, pincode: v.pincode } }) },
                });
                setUser(user);
                toast('Details saved', 'success');
            });
        }

        if (form.dataset.form === 'password') {
            if (!v.currentPassword || !v.newPassword) return toast('Please fill in both passwords', 'error');
            if (v.newPassword.length < 8) return toast('New password must be at least 8 characters', 'error');
            withBusy(button, async () => {
                await api('/auth/password', { method: 'PATCH', body: v });
                form.reset();
                toast('Password updated', 'success');
            });
        }
    });
}
