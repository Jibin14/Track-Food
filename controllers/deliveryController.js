const Order = require('../models/orderModel');
const Shift = require('../models/shiftModel');
const ErrorHandler = require('../utils/errorHandler');
const { earningFor, closeStale, goOnline, goOffline } = require('../utils/shifts');
const { round2 } = require('../utils/pricing');

// Everything here is for users with the "delivery" role (see routes/deliveryRoutes.js).
//
// Flow for a rider (like the partner apps of food delivery services):
//   log in / go online → kitchen starts preparing → order shows up as a new request for every online rider
//   → a rider accepts it (first one wins) → picks it up (status: out_for_delivery)
//   → delivers it and collects the cash (status: delivered) → earns riderPay for it
//
// Time online is recorded as shifts (models/shiftModel.js) and shown as "login hours".

const CUSTOMER_FIELDS = 'name';
const ACTIVE = ['placed', 'preparing', 'out_for_delivery'];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 62;

const itemCount = (o) => o.items.reduce((n, l) => n + l.quantity, 0);
const historyAt = (o, status) => o.statusHistory.find((h) => h.status === status)?.at || null;
const area = (o) => ({ city: o.deliveryAddress.city, pincode: o.deliveryAddress.pincode });
const earningOf = (o) => o.riderEarning ?? earningFor(o);

// Before a rider accepts an order they only see the area, not the customer's address or phone.
const preview = (o) => ({
    _id: o._id,
    status: o.status,
    createdAt: o.createdAt,
    itemCount: itemCount(o),
    items: o.items.map((l) => ({ name: l.name, emoji: l.emoji, quantity: l.quantity })),
    total: o.total,
    paymentMethod: o.paymentMethod,
    area: area(o),
    earning: earningFor(o),
});

// An order the rider is delivering right now: everything they need to deliver it
const active = (o) => ({ ...o.toObject(), earning: earningFor(o) });

const shiftInfo = (s) => (s ? { _id: s._id, startedAt: s.startedAt, lastSeenAt: s.lastSeenAt } : null);

// Milliseconds of a shift that fall inside [from, to)
const msInRange = (s, from, to) => {
    const start = Math.max(new Date(s.startedAt).getTime(), from.getTime());
    const end = Math.min(s.endedAt ? new Date(s.endedAt).getTime() : Date.now(), to.getTime());
    return Math.max(0, end - start);
};

const parseDate = (v) => {
    if (!v) return null;
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d;
};

// GET /api/delivery/orders?since=<start of the rider's day, ISO>
exports.getDeliveryBoard = async (req, res) => {
    const me = req.user._id;
    const shift = req.shift;
    const now = new Date();
    let since = parseDate(req.query.since) || new Date(now.getTime() - DAY_MS);
    if (since > now || now - since > 2 * DAY_MS) since = new Date(now.getTime() - DAY_MS);

    const [available, mine, doneToday, shiftsToday] = await Promise.all([
        shift
            ? Order.find({ status: 'preparing', deliveryPartner: null }).sort({ createdAt: 1 }).limit(50)
            : [],
        Order.find({ deliveryPartner: me, status: { $in: ACTIVE } })
            .sort({ assignedAt: 1 })
            .populate('user', CUSTOMER_FIELDS),
        Order.find({ deliveryPartner: me, statusHistory: { $elemMatch: { status: 'delivered', at: { $gte: since } } } })
            .select('total paymentMethod deliveryFee riderEarning'),
        Shift.find({ partner: me, startedAt: { $lt: now }, $or: [{ endedAt: null }, { endedAt: { $gt: since } }] })
            .select('startedAt endedAt'),
    ]);

    res.status(200).json({
        success: true,
        online: Boolean(shift),
        shift: shiftInfo(shift),
        available: available.map(preview),
        mine: mine.map(active),
        today: {
            since,
            deliveries: doneToday.length,
            earnings: round2(doneToday.reduce((s, o) => s + earningOf(o), 0)),
            cash: round2(doneToday.filter((o) => o.paymentMethod === 'cod').reduce((s, o) => s + o.total, 0)),
            onlineMs: shiftsToday.reduce((s, sh) => s + msInRange(sh, since, now), 0),
            firstLoginAt: shiftsToday.length ? shiftsToday.reduce((a, sh) => (sh.startedAt < a ? sh.startedAt : a), shiftsToday[0].startedAt) : null,
        },
    });
};

// POST /api/delivery/online
exports.goOnline = async (req, res) => {
    const shift = await goOnline(req.user._id);
    res.status(200).json({ success: true, online: true, shift: shiftInfo(shift), message: "You're online. New orders will show up here." });
};

// POST /api/delivery/offline
exports.goOffline = async (req, res) => {
    const activeCount = await Order.countDocuments({ deliveryPartner: req.user._id, status: { $in: ACTIVE } });
    if (activeCount) {
        throw new ErrorHandler(`Finish your ${activeCount === 1 ? 'active delivery' : `${activeCount} active deliveries`} before going offline`, 409);
    }
    await goOffline(req.user._id, 'offline');
    res.status(200).json({ success: true, online: false, message: "You're offline. You won't get new orders." });
};

// GET /api/delivery/orders/:id  - full details of an order the rider has (or had)
exports.getDeliveryOrder = async (req, res) => {
    const order = await Order.findById(req.params.id).populate('user', CUSTOMER_FIELDS);
    if (!order) throw new ErrorHandler('Order not found', 404);

    const mine = order.deliveryPartner && order.deliveryPartner.equals(req.user._id);
    if (!mine) {
        // An open request: the same preview the board shows
        if (order.status === 'preparing' && !order.deliveryPartner) {
            return res.status(200).json({ success: true, mine: false, order: preview(order) });
        }
        throw new ErrorHandler('Order not found', 404);
    }

    // Once the order is done, the customer's phone and street address are no longer shown
    const done = !ACTIVE.includes(order.status);
    res.status(200).json({
        success: true,
        mine: true,
        order: {
            _id: order._id,
            status: order.status,
            createdAt: order.createdAt,
            assignedAt: order.assignedAt,
            pickedUpAt: historyAt(order, 'out_for_delivery'),
            deliveredAt: historyAt(order, 'delivered'),
            statusHistory: order.statusHistory,
            items: order.items.map((l) => ({ name: l.name, emoji: l.emoji, quantity: l.quantity, price: l.price })),
            itemCount: itemCount(order),
            subtotal: order.subtotal,
            deliveryFee: order.deliveryFee,
            tax: order.tax,
            total: order.total,
            paymentMethod: order.paymentMethod,
            notes: done ? '' : order.notes,
            customer: { name: order.user?.name || 'Customer', ...(done ? {} : { phone: order.phone }) },
            deliveryAddress: done ? area(order) : order.deliveryAddress,
            earning: order.status === 'cancelled' ? 0 : earningOf(order),
        },
    });
};

// GET /api/delivery/activity?from=ISO&to=ISO  - shifts and delivered orders, for history and earnings
exports.getActivity = async (req, res) => {
    const me = req.user._id;
    const now = new Date();
    const to = parseDate(req.query.to) || now;
    let from = parseDate(req.query.from) || new Date(to.getTime() - 7 * DAY_MS);
    if (from >= to) throw new ErrorHandler('"from" must be before "to"', 400);
    if (to - from > MAX_RANGE_DAYS * DAY_MS) from = new Date(to.getTime() - MAX_RANGE_DAYS * DAY_MS);

    await closeStale(me);
    const [shifts, delivered] = await Promise.all([
        Shift.find({ partner: me, startedAt: { $lt: to }, $or: [{ endedAt: null }, { endedAt: { $gt: from } }] })
            .sort({ startedAt: -1 })
            .limit(500)
            .lean(),
        Order.find({ deliveryPartner: me, statusHistory: { $elemMatch: { status: 'delivered', at: { $gte: from, $lt: to } } } })
            .sort({ updatedAt: -1 })
            .limit(500)
            .populate('user', CUSTOMER_FIELDS),
    ]);

    res.status(200).json({
        success: true,
        from,
        to,
        shifts: shifts.map((s) => ({
            _id: s._id,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
            isOpen: s.isOpen,
            endReason: s.endReason,
        })),
        deliveries: delivered.map((o) => ({
            _id: o._id,
            customer: o.user?.name || 'Customer',
            area: area(o),
            itemCount: itemCount(o),
            total: o.total,
            paymentMethod: o.paymentMethod,
            earning: earningOf(o),
            createdAt: o.createdAt,
            assignedAt: o.assignedAt,
            pickedUpAt: historyAt(o, 'out_for_delivery'),
            deliveredAt: historyAt(o, 'delivered'),
        })),
    });
};

// Runs one guarded update; if nothing matched, explains why.
async function guardedUpdate(req, filter, update, explain) {
    const result = await Order.updateOne({ _id: req.params.id, ...filter }, update);
    if (result.matchedCount === 1) {
        const order = await Order.findById(req.params.id).populate('user', CUSTOMER_FIELDS);
        return order;
    }
    const order = await Order.findById(req.params.id).select('status deliveryPartner');
    if (!order) throw new ErrorHandler('Order not found', 404);
    throw new ErrorHandler(explain(order), 409);
}

const isMine = (req, order) => order.deliveryPartner && order.deliveryPartner.equals(req.user._id);
const statusText = (s) => s.replace(/_/g, ' ');

// POST /api/delivery/orders/:id/accept
exports.acceptOrder = async (req, res) => {
    if (!req.shift) throw new ErrorHandler('Go online to accept orders', 409);
    const order = await guardedUpdate(
        req,
        { status: 'preparing', deliveryPartner: null },
        { $set: { deliveryPartner: req.user._id, assignedAt: new Date() } },
        (o) => {
            if (isMine(req, o)) return 'You already have this order';
            if (o.deliveryPartner) return 'Another rider already accepted this order';
            return `This order is ${statusText(o.status)} and can't be accepted`;
        }
    );
    res.status(200).json({ success: true, message: 'Order accepted. Head to the kitchen to pick it up.', order: active(order) });
};

// POST /api/delivery/orders/:id/release  - hand an order back before picking it up
exports.releaseOrder = async (req, res) => {
    const order = await guardedUpdate(
        req,
        { deliveryPartner: req.user._id, status: { $in: ['placed', 'preparing'] } },
        { $set: { deliveryPartner: null, assignedAt: null } },
        (o) => (isMine(req, o)
            ? 'You already picked this order up, so you have to deliver it'
            : 'This order is not assigned to you')
    );
    res.status(200).json({ success: true, message: 'Order handed back. Another rider can take it now.', order: { _id: order._id, status: order.status } });
};

// POST /api/delivery/orders/:id/pickup  - preparing → out_for_delivery
exports.pickUpOrder = async (req, res) => {
    const order = await guardedUpdate(
        req,
        { deliveryPartner: req.user._id, status: 'preparing' },
        { $set: { status: 'out_for_delivery' }, $push: { statusHistory: { status: 'out_for_delivery', at: new Date() } } },
        (o) => {
            if (!isMine(req, o)) return 'This order is not assigned to you';
            if (o.status === 'placed') return "The kitchen hasn't started this order yet";
            return `This order is already ${statusText(o.status)}`;
        }
    );
    res.status(200).json({ success: true, message: 'Picked up. The customer can see you are on the way.', order: active(order) });
};

// POST /api/delivery/orders/:id/deliver  - out_for_delivery → delivered
exports.deliverOrder = async (req, res) => {
    const order = await guardedUpdate(
        req,
        { deliveryPartner: req.user._id, status: 'out_for_delivery' },
        { $set: { status: 'delivered' }, $push: { statusHistory: { status: 'delivered', at: new Date() } } },
        (o) => {
            if (!isMine(req, o)) return 'This order is not assigned to you';
            if (o.status === 'preparing' || o.status === 'placed') return 'Mark the order as picked up first';
            return `This order is already ${statusText(o.status)}`;
        }
    );
    // Fix the pay for this order now, so later changes to riderPay don't change past earnings
    const earning = earningFor(order);
    await Order.updateOne({ _id: order._id, riderEarning: null }, { $set: { riderEarning: earning } });
    res.status(200).json({ success: true, message: 'Delivered. Nice work!', earning, order: { _id: order._id, status: order.status } });
};
