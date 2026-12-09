const express = require('express');
const {
    getMenu,
    getMenuItem,
    createMenuItem,
    updateMenuItem,
    deleteMenuItem,
} = require('../controllers/menuController');
const { isAuthenticated, authorizeRoles } = require('../middleware/auth');

const router = express.Router();
const adminOnly = [isAuthenticated, authorizeRoles('admin')];

router.route('/').get(getMenu).post(...adminOnly, createMenuItem);
router
    .route('/:id')
    .get(getMenuItem)
    .patch(...adminOnly, updateMenuItem)
    .delete(...adminOnly, deleteMenuItem);

module.exports = router;
