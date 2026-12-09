const express = require('express');
const {
    createOrder,
    getMyOrders,
    getOrder,
    cancelOrder,
    logOrderToTracker,
    getAllOrders,
    updateOrderStatus,
    assignDeliveryPartner,
} = require('../controllers/orderController');
const { isAuthenticated, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(isAuthenticated);

router.route('/').post(createOrder).get(getMyOrders);
// Before /:id so "admin" isn't read as an id
router.get('/admin/all', authorizeRoles('admin'), getAllOrders);
router.get('/:id', getOrder);
router.post('/:id/cancel', cancelOrder);
router.post('/:id/log', logOrderToTracker);
router.patch('/:id/status', authorizeRoles('admin'), updateOrderStatus);
router.patch('/:id/assign', authorizeRoles('admin'), assignDeliveryPartner);

module.exports = router;
