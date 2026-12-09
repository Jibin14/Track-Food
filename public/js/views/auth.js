import { api } from '../api.js';
import { refreshUser } from '../store.js';
import { html, setHTML, toast, formValues, withBusy } from '../ui.js';

// Only follow "next" to pages inside this app
const safeNext = (params) => {
    const next = params.get('next') || '/';
    return /^\/[a-z0-9/]*$/i.test(next) ? next : '/';
};

function authLayout(el, { title, subtitle, form, footer, aside }) {
    setHTML(el, html`
        <div class="auth">
            <div class="auth-card card">
                <h1>${title}</h1>
                <p class="muted">${subtitle}</p>
                ${form}
                <p class="auth-footer">${footer}</p>
            </div>
            <div class="auth-aside" aria-hidden="true">${aside}</div>
        </div>`);
}

const perks = html`
    <ul class="perks">
        <li><span>🍲</span><div><b>Order in a few taps</b><p>Fresh dishes with calories and macros on every item.</p></div></li>
        <li><span>🛵</span><div><b>Live order tracking</b><p>See your order go from the kitchen to your door.</p></div></li>
        <li><span>📊</span><div><b>Built-in food diary</b><p>Log meals, set goals and watch your week at a glance.</p></div></li>
    </ul>`;

export async function loginView(el, { params, navigate }) {
    const next = safeNext(params);
    authLayout(el, {
        title: 'Welcome back 👋',
        subtitle: 'Log in to order and track your food.',
        form: html`
            <form class="form" data-role="form" novalidate>
                <label>Email<input type="email" name="email" autocomplete="email" required></label>
                <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
                <button class="btn btn-primary btn-block btn-lg" type="submit">Log in</button>
            </form>`,
        footer: html`New here? <a href="#/register${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}">Create an account</a>`,
        aside: perks,
    });

    const form = el.querySelector('[data-role="form"]');
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const { email, password } = formValues(form);
        if (!email || !password) return toast('Please enter your email and password', 'error');
        withBusy(form.querySelector('[type="submit"]'), async () => {
            await api('/auth/login', { method: 'POST', body: { email, password } });
            const user = await refreshUser();
            toast(`Welcome back, ${user.name.split(' ')[0]}!`, 'success');
            navigate(`#${next}`);
        });
    });
}

export async function registerView(el, { params, navigate }) {
    const next = safeNext(params);
    authLayout(el, {
        title: 'Create your account',
        subtitle: 'Order food and track your nutrition in one place.',
        form: html`
            <form class="form" data-role="form" novalidate>
                <label>Name<input type="text" name="name" autocomplete="name" maxlength="50" required></label>
                <label>Email<input type="email" name="email" autocomplete="email" required></label>
                <label>Password<input type="password" name="password" autocomplete="new-password" minlength="8" required>
                    <span class="hint">At least 8 characters.</span></label>
                <button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button>
            </form>`,
        footer: html`Already have an account? <a href="#/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}">Log in</a>`,
        aside: perks,
    });

    const form = el.querySelector('[data-role="form"]');
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const { name, email, password } = formValues(form);
        if (!name || !email || !password) return toast('Please fill in every field', 'error');
        if (password.length < 8) return toast('Password must be at least 8 characters', 'error');
        withBusy(form.querySelector('[type="submit"]'), async () => {
            await api('/auth/register', { method: 'POST', body: { name, email, password } });
            await refreshUser();
            toast('Your account is ready. Enjoy! 🎉', 'success');
            navigate(`#${next}`);
        });
    });
}
