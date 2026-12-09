const Shift = require('../models/shiftModel');
const { riderPay } = require('../config/appConfig');
const { round2 } = require('./pricing');

// A rider who hasn't used the app for this long is taken offline; the shift ends at their last activity
const IDLE_MS = 2 * 60 * 60 * 1000;

// What the rider earns for one delivered order
const earningFor = (order) => round2(riderPay.base + (order.deliveryFee || 0) * riderPay.shareOfDeliveryFee);

// Milliseconds of a shift that fall inside [from, to); an open shift runs until now
const msInRange = (s, from, to) => {
    const start = Math.max(new Date(s.startedAt).getTime(), from.getTime());
    const end = Math.min(s.endedAt ? new Date(s.endedAt).getTime() : Date.now(), to.getTime());
    return Math.max(0, end - start);
};

// Ends shifts that went idle (the rider closed the app without going offline)
async function closeStale(partner) {
    const filter = { isOpen: true, lastSeenAt: { $lt: new Date(Date.now() - IDLE_MS) } };
    if (partner) filter.partner = partner;
    const stale = await Shift.find(filter).select('lastSeenAt');
    if (!stale.length) return;
    await Shift.bulkWrite(stale.map((s) => ({
        updateOne: {
            filter: { _id: s._id, isOpen: true },
            update: { $set: { isOpen: false, endedAt: s.lastSeenAt, endReason: 'timeout' } },
        },
    })));
}

// Current open shift (after closing an idle one), bumping its "last seen" time
async function touch(partner) {
    await closeStale(partner);
    return Shift.findOneAndUpdate({ partner, isOpen: true }, { $set: { lastSeenAt: new Date() } }, { returnDocument: 'after' });
}

// Starts a shift, or returns the one already running
async function goOnline(partner) {
    const open = await touch(partner);
    if (open) return open;
    const now = new Date();
    try {
        return await Shift.create({ partner, startedAt: now, lastSeenAt: now });
    } catch (err) {
        if (err.code === 11000) return Shift.findOne({ partner, isOpen: true }); // started at the same moment elsewhere
        throw err;
    }
}

async function goOffline(partner, reason = 'offline') {
    await closeStale(partner);
    return Shift.findOneAndUpdate(
        { partner, isOpen: true },
        { $set: { isOpen: false, endedAt: new Date(), lastSeenAt: new Date(), endReason: reason } },
        { returnDocument: 'after' }
    );
}

module.exports = { IDLE_MS, earningFor, msInRange, closeStale, touch, goOnline, goOffline };
