const { deliveryFee, freeDeliveryMin, taxRate } = require('../config/appConfig');

const round2 = (n) => Math.round(n * 100) / 100;

// The frontend shows the same numbers, but the server's calculation is the one that is charged
const priceOrder = (subtotal) => {
    const fee = subtotal >= freeDeliveryMin ? 0 : deliveryFee;
    const tax = round2(subtotal * taxRate);
    return {
        subtotal: round2(subtotal),
        deliveryFee: fee,
        tax,
        total: round2(subtotal + fee + tax),
    };
};

module.exports = { priceOrder, round2 };
