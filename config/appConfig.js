// Business settings shared by the API and (via GET /api/config) the frontend.
module.exports = {
    currency: 'INR',
    deliveryFee: 40,
    freeDeliveryMin: 499, // orders with a subtotal at or above this ship free
    taxRate: 0.05,
    maxQtyPerItem: 20,
    // What a delivery partner earns per delivered order: base pay + a share of the order's delivery fee
    riderPay: { base: 30, shareOfDeliveryFee: 0.5 },

    categories: ['Starters', 'Bowls', 'Burgers & Wraps', 'Pizza', 'Mains', 'Desserts', 'Drinks'],
    tags: ['veg', 'vegan', 'spicy', 'high-protein', 'gluten-free'],
    mealTypes: ['breakfast', 'lunch', 'dinner', 'snack'],
    paymentMethods: ['cod'], // cash on delivery only; no card details are ever collected

    orderStatuses: ['placed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'],
    // Which status an admin may move an order to from each status
    statusTransitions: {
        placed: ['preparing', 'cancelled'],
        preparing: ['out_for_delivery', 'cancelled'],
        out_for_delivery: ['delivered'],
        delivered: [],
        cancelled: [],
    },
};
