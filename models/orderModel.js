const mongoose = require('mongoose');
const { orderStatuses, paymentMethods, maxQtyPerItem } = require('../config/appConfig');

// Each line keeps a copy of the item as it was when ordered,
// so later menu edits don't change past orders.
const orderLineSchema = new mongoose.Schema(
    {
        menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
        name: { type: String, required: true },
        emoji: String,
        price: { type: Number, required: true, min: 0 },
        quantity: { type: Number, required: true, min: 1, max: maxQtyPerItem },
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
    },
    { _id: false }
);

const orderSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        items: {
            type: [orderLineSchema],
            validate: [(v) => v.length > 0, 'An order needs at least one item'],
        },
        subtotal: { type: Number, required: true },
        deliveryFee: { type: Number, required: true },
        tax: { type: Number, required: true },
        total: { type: Number, required: true },
        deliveryAddress: {
            line1: {
                type: String,
                required: [true, 'Please enter the delivery address'],
                trim: true,
                maxLength: [200, 'Address is too long'],
            },
            city: {
                type: String,
                required: [true, 'Please enter the city'],
                trim: true,
                maxLength: [60, 'City is too long'],
            },
            pincode: {
                type: String,
                required: [true, 'Please enter the PIN / postal code'],
                trim: true,
                match: [/^[A-Za-z0-9 -]{3,10}$/, 'Please enter a valid PIN / postal code'],
            },
        },
        phone: {
            type: String,
            required: [true, 'Please enter a phone number'],
            trim: true,
            match: [/^\+?[\d\s-]{7,16}$/, 'Please enter a valid phone number'],
        },
        notes: { type: String, trim: true, maxLength: [300, 'Notes cannot exceed 300 characters'], default: '' },
        paymentMethod: {
            type: String,
            enum: { values: paymentMethods, message: 'Unsupported payment method' },
            default: 'cod',
        },
        status: { type: String, enum: orderStatuses, default: 'placed' },
        statusHistory: [
            {
                _id: false,
                status: { type: String, enum: orderStatuses },
                at: { type: Date, default: Date.now },
            },
        ],
        loggedToTracker: { type: Boolean, default: false },
        // The rider bringing the order (a user with the "delivery" role)
        deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        assignedAt: { type: Date, default: null },
        // What the rider earned for it, fixed when it is delivered (see utils/shifts.js)
        riderEarning: { type: Number, default: null },
    },
    { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ deliveryPartner: 1, status: 1 });

module.exports = mongoose.model('Order', orderSchema);
