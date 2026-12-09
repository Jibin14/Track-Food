const mongoose = require('mongoose');

// One online session of a delivery partner ("login hours").
// Starts when the rider logs in or goes online; ends when they go offline, log out,
// or stop using the app for a long time (see utils/shifts.js).
const shiftSchema = new mongoose.Schema(
    {
        partner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        startedAt: { type: Date, required: true },
        endedAt: { type: Date, default: null },
        lastSeenAt: { type: Date, required: true },
        isOpen: { type: Boolean, default: true },
        endReason: { type: String, enum: ['offline', 'logout', 'timeout', 'role_changed', null], default: null },
    },
    { timestamps: true }
);

shiftSchema.index({ partner: 1, startedAt: -1 });
// A rider has at most one open shift
shiftSchema.index({ partner: 1 }, { unique: true, partialFilterExpression: { isOpen: true }, name: 'one_open_shift_per_partner' });

module.exports = mongoose.model('Shift', shiftSchema);
