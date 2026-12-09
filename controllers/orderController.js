const mongoose = require('mongoose');
const Order = require('../models/orderModel');
const MenuItem = require('../models/menuItemModel');
const Food = require('../models/foodModel');
const User = require('../models/userModel');
const ErrorHandler = require('../utils/errorHandler');
const { priceOrder, round2 } = require('../utils/pricing');
const { maxQtyPerItem, mealTypes, orderStatuses, statusTransitions } = require('../config/appConfig');

const MAX_LINES = 50;
const ACTIVE_STATUSES = ['placed', 'preparing', 'out_for_delivery'];

// Admins can see any order; everyone else only their own (others look like 404s)
const findVisibleOrder = async (req) => {
    const order = await Order.findById(req.params.id);
    const isOwner = order && order.user.equals(req.user._id);
    if (!order || (!isOwner && req.user.role !== 'admin')) {
        throw new ErrorHandler('Order not found', 404);
    }
    return order;
};

// POST /api/orders
// Body: { items: [{ menuItem, quantity }], deliveryAddress: { line1, city, pincode }, phone, notes?, paymentMethod? }
// Prices and nutrition always come from the database, never from the request.
exports.createOrder = async (req, res) => {
    const { items, deliveryAddress, phone, notes, paymentMethod } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
        throw new ErrorHandler('Your cart is empty', 400);
    }
    if (items.length > MAX_LINES) {
        throw new ErrorHandler(`An order can have at most ${MAX_LINES} different items`, 400);
    }

    // Merge repeated lines for the same item
    const qtyById = new Map();
    for (const line of items) {
        const id = String(line?.menuItem ?? '');
        const qty = Number(line?.quantity);
        if (!mongoose.isValidObjectId(id)) throw new ErrorHandler('Invalid menu item in cart', 400);
        if (!Number.isInteger(qty) || qty < 1) throw new ErrorHandler('Quantities must be whole numbers of at least 1', 400);
        qtyById.set(id, (qtyById.get(id) || 0) + qty);
    }

    const menuItems = await MenuItem.find({ _id: { $in: [...qtyById.keys()] } });
    if (menuItems.length !== qtyById.size) {
        throw new ErrorHandler('Some items in your cart are no longer on the menu', 400);
    }

    const lines = menuItems.map((item) => {
        const quantity = qtyById.get(String(item._id));
        if (!item.available) throw new ErrorHandler(`${item.name} is sold out right now`, 400);
        if (quantity > maxQtyPerItem) throw new ErrorHandler(`You can order at most ${maxQtyPerItem} of ${item.name}`, 400);
        return {
            menuItem: item._id,
            name: item.name,
            emoji: item.emoji,
            price: item.price,
            quantity,
            calories: item.calories,
            protein: item.protein,
            carbs: item.carbs,
            fat: item.fat,
        };
    });

    const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);

    const order = await Order.create({
        user: req.user._id,
        items: lines,
        ...priceOrder(subtotal),
        deliveryAddress,
        phone,
        notes,
        paymentMethod,
        status: 'placed',
        statusHistory: [{ status: 'placed' }],
    });

    res.status(201).json({ success: true, order });
};

// GET /api/orders  - the logged-in user's orders, newest first
exports.getMyOrders = async (req, res) => {
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100);
    res.status(200).json({ success: true, count: orders.length, orders });
};

// GET /api/orders/:id
exports.getOrder = async (req, res) => {
    const order = await findVisibleOrder(req);
    await order.populate('deliveryPartner', 'name phone');
    res.status(200).json({ success: true, order });
};

// POST /api/orders/:id/cancel  - customers can cancel only before the kitchen starts
exports.cancelOrder = async (req, res) => {
    const result = await Order.updateOne(
        { _id: req.params.id, user: req.user._id, status: 'placed' },
        { $set: { status: 'cancelled' }, $push: { statusHistory: { status: 'cancelled', at: new Date() } } }
    );
    if (result.matchedCount === 0) {
        const exists = await Order.exists({ _id: req.params.id, user: req.user._id });
        if (!exists) throw new ErrorHandler('Order not found', 404);
        throw new ErrorHandler('This order is already being prepared and can no longer be cancelled', 409);
    }
    const order = await Order.findById(req.params.id);
    res.status(200).json({ success: true, order });
};

// POST /api/orders/:id/log  Body: { mealType? }
// Adds every item of the order to the user's food diary, once per order.
exports.logOrderToTracker = async (req, res) => {
    const mealType = req.body?.mealType ?? 'lunch';
    if (!mealTypes.includes(mealType)) {
        throw new ErrorHandler(`mealType must be one of: ${mealTypes.join(', ')}`, 400);
    }

    // Claim the order atomically so double-clicks can't log it twice
    const order = await Order.findOneAndUpdate(
        { _id: req.params.id, user: req.user._id, loggedToTracker: false, status: { $ne: 'cancelled' } },
        { $set: { loggedToTracker: true } },
        { returnDocument: 'after' }
    );

    if (!order) {
        const existing = await Order.findOne({ _id: req.params.id, user: req.user._id });
        if (!existing) throw new ErrorHandler('Order not found', 404);
        if (existing.status === 'cancelled') throw new ErrorHandler('Cancelled orders cannot be logged', 409);
        throw new ErrorHandler('This order is already in your food diary', 409);
    }

    const eatenAt = new Date();
    const entries = order.items.map((line) => ({
        user: req.user._id,
        order: order._id,
        name: line.quantity > 1 ? `${line.name} ×${line.quantity}` : line.name,
        mealType,
        calories: round2(line.calories * line.quantity),
        protein: round2(line.protein * line.quantity),
        carbs: round2(line.carbs * line.quantity),
        fat: round2(line.fat * line.quantity),
        eatenAt,
    }));

    try {
        await Food.insertMany(entries);
    } catch (err) {
        await Order.updateOne({ _id: order._id }, { $set: { loggedToTracker: false } });
        throw err;
    }

    res.status(201).json({ success: true, count: entries.length, order });
};

// GET /api/orders/admin/all?status=placed  (admin)
exports.getAllOrders = async (req, res) => {
    const filter = {};
    if (req.query.status !== undefined) {
        if (!orderStatuses.includes(req.query.status)) {
            throw new ErrorHandler(`status must be one of: ${orderStatuses.join(', ')}`, 400);
        }
        filter.status = req.query.status;
    }
    const orders = await Order.find(filter)
        .sort({ createdAt: -1 })
        .limit(200)
        .populate('user', 'name email')
        .populate('deliveryPartner', 'name phone');
    res.status(200).json({ success: true, count: orders.length, orders });
};

// PATCH /api/orders/:id/status  Body: { status }  (admin)
exports.updateOrderStatus = async (req, res) => {
    const { status } = req.body;
    if (!orderStatuses.includes(status)) {
        throw new ErrorHandler(`status must be one of: ${orderStatuses.join(', ')}`, 400);
    }
    const order = await Order.findById(req.params.id);
    if (!order) throw new ErrorHandler('Order not found', 404);

    const allowed = statusTransitions[order.status] || [];
    if (!allowed.includes(status)) {
        throw new ErrorHandler(`An order that is ${order.status.replace(/_/g, ' ')} cannot move to "${status}"`, 409);
    }

    // Only apply if nobody changed the status in the meantime
    const result = await Order.updateOne(
        { _id: order._id, status: order.status },
        { $set: { status }, $push: { statusHistory: { status, at: new Date() } } }
    );
    if (result.matchedCount === 0) {
        throw new ErrorHandler('The order changed while you were updating it, please refresh', 409);
    }

    const updated = await Order.findById(order._id).populate('user', 'name email').populate('deliveryPartner', 'name phone');
    res.status(200).json({ success: true, order: updated });
};

// PATCH /api/orders/:id/assign  Body: { partner: <user id> | null }  (admin)
// Gives an active order to a delivery partner, swaps the rider, or removes them.
exports.assignDeliveryPartner = async (req, res) => {
    const partnerId = req.body?.partner ?? null;
    let partner = null;
    if (partnerId !== null) {
        partner = await User.findById(partnerId).select('name role');
        if (!partner || partner.role !== 'delivery') {
            throw new ErrorHandler('Choose an account with the delivery partner role', 400);
        }
    }

    const result = await Order.updateOne(
        { _id: req.params.id, status: { $in: ACTIVE_STATUSES } },
        { $set: { deliveryPartner: partner ? partner._id : null, assignedAt: partner ? new Date() : null } }
    );
    if (result.matchedCount === 0) {
        if (!(await Order.exists({ _id: req.params.id }))) throw new ErrorHandler('Order not found', 404);
        throw new ErrorHandler('Only orders that are still in progress can be assigned', 409);
    }

    const order = await Order.findById(req.params.id).populate('user', 'name email').populate('deliveryPartner', 'name phone');
    res.status(200).json({ success: true, order });
};
