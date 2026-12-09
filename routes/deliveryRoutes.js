const express = require('express');
const {
    getDeliveryBoard,
    goOnline,
    goOffline,
    getDeliveryOrder,
    getActivity,
    acceptOrder,
    releaseOrder,
    pickUpOrder,
    deliverOrder,
} = require('../controllers/deliveryController');
const { isAuthenticated, authorizeRoles } = require('../middleware/auth');
const { touch } = require('../utils/shifts');

const router = express.Router();

// Only delivery partners
router.use(isAuthenticated, authorizeRoles('delivery'));

// Every request counts as activity: keeps the rider's shift open and sets req.shift (null when offline)
router.use(async (req, res, next) => {
    req.shift = await touch(req.user._id);
    next();
});

router.post('/online', goOnline);
router.post('/offline', goOffline);
router.get('/activity', getActivity);
router.get('/orders', getDeliveryBoard);
router.get('/orders/:id', getDeliveryOrder);
router.post('/orders/:id/accept', acceptOrder);
router.post('/orders/:id/release', releaseOrder);
router.post('/orders/:id/pickup', pickUpOrder);
router.post('/orders/:id/deliver', deliverOrder);

module.exports = router;
