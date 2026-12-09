const User = require('../models/userModel');
const Order = require('../models/orderModel');
const Shift = require('../models/shiftModel');
const ErrorHandler = require('../utils/errorHandler');
const shifts = require('../utils/shifts');

const ROLES = User.schema.path('role').enumValues; // ['user', 'delivery', 'admin']
const ROLE_NAMES = { user: 'a regular user', delivery: 'a delivery partner', admin: 'an admin' };
const MAX_USERS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 62;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/users?search=&role=   (admin)
// Every account with its order count and amount spent (cancelled orders excluded).
exports.getAllUsers = async (req, res) => {
    const filter = {};
    const search = String(req.query.search ?? '').trim().slice(0, 100);
    if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ name: rx }, { email: rx }];
    }
    if (req.query.role) {
        if (!ROLES.includes(req.query.role)) throw new ErrorHandler(`Role must be one of: ${ROLES.join(', ')}`, 400);
        filter.role = req.query.role;
    }

    const users = await User.find(filter)
        .select('name email role phone createdAt')
        .sort({ createdAt: -1 })
        .limit(MAX_USERS)
        .lean();

    const stats = await Order.aggregate([
        { $match: { user: { $in: users.map((u) => u._id) }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$user', orders: { $sum: 1 }, spent: { $sum: '$total' }, lastOrderAt: { $max: '$createdAt' } } },
    ]);
    const byUser = new Map(stats.map((s) => [String(s._id), s]));

    const roleCounts = await User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]);
    const roles = Object.fromEntries(ROLES.map((r) => [r, roleCounts.find((c) => c._id === r)?.n ?? 0]));
    const total = Object.values(roles).reduce((a, b) => a + b, 0);

    // Deliveries done by each rider in the list
    const riderIds = users.filter((u) => u.role === 'delivery').map((u) => u._id);
    const riderStats = riderIds.length ? await Order.aggregate([
        { $match: { deliveryPartner: { $in: riderIds } } },
        { $group: { _id: '$deliveryPartner', delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
            active: { $sum: { $cond: [{ $in: ['$status', ['placed', 'preparing', 'out_for_delivery']] }, 1, 0] } } } },
    ]) : [];
    const byRider = new Map(riderStats.map((r) => [String(r._id), r]));

    // Which riders are online right now, and since when
    if (riderIds.length) await shifts.closeStale();
    const openShifts = riderIds.length ? await Shift.find({ partner: { $in: riderIds }, isOpen: true }).select('partner startedAt').lean() : [];
    const onlineSince = new Map(openShifts.map((sh) => [String(sh.partner), sh.startedAt]));

    res.status(200).json({
        success: true,
        count: users.length,
        total,
        admins: roles.admin,
        roles,
        users: users.map((u) => {
            const s = byUser.get(String(u._id));
            const r = byRider.get(String(u._id));
            return {
                ...u,
                orders: s?.orders ?? 0,
                spent: Math.round((s?.spent ?? 0) * 100) / 100,
                lastOrderAt: s?.lastOrderAt ?? null,
                ...(u.role === 'delivery' ? { deliveries: { delivered: r?.delivered ?? 0, active: r?.active ?? 0 }, onlineSince: onlineSince.get(String(u._id)) ?? null } : {}),
                isSelf: String(u._id) === String(req.user._id),
            };
        }),
    });
};

// POST /api/users   (admin)
// Body: { name, email, password, role?, phone? }
// Creates an account for someone else (e.g. a new driver or a second admin) with a starting password
// the admin passes on to them. They can change it later under Profile.
exports.createUser = async (req, res) => {
    const { name, email, password, phone } = req.body || {};
    const role = req.body?.role ?? 'user';
    if (!ROLES.includes(role)) throw new ErrorHandler(`Role must be one of: ${ROLES.join(', ')}`, 400);
    if (typeof password !== 'string' || password.length < 8) {
        throw new ErrorHandler('The starting password must be at least 8 characters', 400);
    }
    if (role === 'delivery' && !String(phone ?? '').trim()) {
        throw new ErrorHandler('Add a phone number for delivery partners, so customers can call them', 400);
    }

    // Only these fields; a duplicate email becomes a 409 in middleware/error.js
    const user = await User.create({
        name,
        email,
        password,
        role,
        ...(String(phone ?? '').trim() ? { phone: String(phone).trim() } : {}),
    });

    res.status(201).json({
        success: true,
        message: `${user.name} was added as ${ROLE_NAMES[role]}`,
        user: { _id: user._id, name: user.name, email: user.email, role: user.role, phone: user.phone, createdAt: user.createdAt },
    });
};

// PATCH /api/users/:id/role  { role: 'user' | 'delivery' | 'admin' }   (admin)
exports.updateUserRole = async (req, res) => {
    const role = req.body?.role;
    if (!ROLES.includes(role)) throw new ErrorHandler(`Role must be one of: ${ROLES.join(', ')}`, 400);

    // An admin can't change their own role, so they can't lock themselves out by mistake.
    if (String(req.params.id) === String(req.user._id)) {
        throw new ErrorHandler('You cannot change your own role. Ask another admin to do it.', 400);
    }

    const target = await User.findById(req.params.id).select('name email role');
    if (!target) throw new ErrorHandler('User not found', 404);

    if (target.role === role) {
        return res.status(200).json({ success: true, message: `${target.name} is already ${ROLE_NAMES[role]}`, user: target });
    }

    // Never leave the shop without an admin (e.g. two admins demoting each other at once).
    if (target.role === 'admin' && (await User.countDocuments({ role: 'admin', _id: { $ne: target._id } })) === 0) {
        throw new ErrorHandler('There must always be at least one admin', 400);
    }

    // A rider who is still carrying orders keeps the role until those are handed over.
    if (target.role === 'delivery') {
        const active = await Order.countDocuments({ deliveryPartner: target._id, status: { $in: ['placed', 'preparing', 'out_for_delivery'] } });
        if (active > 0) {
            throw new ErrorHandler(`${target.name} still has ${active} active deliver${active === 1 ? 'y' : 'ies'}. Reassign ${active === 1 ? 'it' : 'them'} in the Orders tab first.`, 409);
        }
    }

    const wasRider = target.role === 'delivery';
    target.role = role;
    await target.save({ validateModifiedOnly: true });
    if (wasRider) await shifts.goOffline(target._id, 'role_changed');

    res.status(200).json({
        success: true,
        message: `${target.name} is now ${ROLE_NAMES[role]}`,
        user: { _id: target._id, name: target.name, email: target.email, role: target.role },
    });
};

// GET /api/users/riders/hours?from=ISO&to=ISO   (admin)
// Every delivery partner's login sessions, login hours, deliveries and pay in the period
exports.getRiderHours = async (req, res) => {
    const now = new Date();
    const parse = (v) => { const d = v ? new Date(String(v)) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
    const to = parse(req.query.to) || now;
    let from = parse(req.query.from) || new Date(to.getTime() - 7 * DAY_MS);
    if (from >= to) throw new ErrorHandler('"from" must be before "to"', 400);
    if (to - from > MAX_RANGE_DAYS * DAY_MS) from = new Date(to.getTime() - MAX_RANGE_DAYS * DAY_MS);

    await shifts.closeStale();
    const riders = await User.find({ role: 'delivery' }).select('name email phone').sort({ name: 1 }).lean();
    const ids = riders.map((r) => r._id);

    const [sessions, delivered, active] = await Promise.all([
        Shift.find({ partner: { $in: ids }, startedAt: { $lt: to }, $or: [{ endedAt: null }, { endedAt: { $gt: from } }] })
            .sort({ startedAt: -1 }).limit(5000).lean(),
        Order.find({ deliveryPartner: { $in: ids }, statusHistory: { $elemMatch: { status: 'delivered', at: { $gte: from, $lt: to } } } })
            .select('deliveryPartner total paymentMethod deliveryFee riderEarning statusHistory').lean(),
        Order.aggregate([
            { $match: { deliveryPartner: { $in: ids }, status: { $in: ['placed', 'preparing', 'out_for_delivery'] } } },
            { $group: { _id: '$deliveryPartner', n: { $sum: 1 } } },
        ]),
    ]);
    const openNow = await Shift.find({ partner: { $in: ids }, isOpen: true }).select('partner startedAt').lean();
    const onlineSince = new Map(openNow.map((s) => [String(s.partner), s.startedAt]));
    const activeBy = new Map(active.map((a) => [String(a._id), a.n]));
    const round2 = (n) => Math.round(n * 100) / 100;
    const deliveredAt = (o) => new Date(o.statusHistory.find((h) => h.status === 'delivered').at).getTime();

    const rows = riders.map((r) => {
        const key = String(r._id);
        const mine = sessions.filter((s) => String(s.partner) === key);
        const orders = delivered.filter((o) => String(o.deliveryPartner) === key);
        const inRange = mine.map((s) => ({ s, ms: shifts.msInRange(s, from, to) })).filter((x) => x.ms > 0);
        const starts = inRange.map(({ s }) => Math.max(new Date(s.startedAt).getTime(), from.getTime()));
        const closed = inRange.filter(({ s }) => !s.isOpen).map(({ s }) => Math.min(new Date(s.endedAt).getTime(), to.getTime()));
        return {
            _id: r._id,
            name: r.name,
            email: r.email,
            phone: r.phone || '',
            onlineSince: onlineSince.get(key) ?? null,
            activeOrders: activeBy.get(key) ?? 0,
            loginMs: inRange.reduce((sum, x) => sum + x.ms, 0),
            firstLoginAt: starts.length ? new Date(Math.min(...starts)) : null,
            lastLogoutAt: closed.length ? new Date(Math.max(...closed)) : null,
            deliveries: orders.length,
            earnings: round2(orders.reduce((sum, o) => sum + (o.riderEarning ?? shifts.earningFor(o)), 0)),
            cash: round2(orders.filter((o) => o.paymentMethod === 'cod').reduce((sum, o) => sum + o.total, 0)),
            sessions: inRange.map(({ s, ms }) => ({
                _id: s._id, startedAt: s.startedAt, endedAt: s.endedAt, isOpen: s.isOpen, endReason: s.endReason, ms,
                deliveries: orders.filter((o) => {
                    const t = deliveredAt(o);
                    return t >= new Date(s.startedAt).getTime() && t <= (s.endedAt ? new Date(s.endedAt).getTime() : Date.now());
                }).length,
            })),
        };
    });

    res.status(200).json({ success: true, from, to, riders: rows });
};
