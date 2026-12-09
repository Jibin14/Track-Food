const express = require('express');
const { getAllUsers, createUser, updateUserRole } = require('../controllers/userController');
const { isAuthenticated, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

// Everything here is admin-only
router.use(isAuthenticated, authorizeRoles('admin'));

router.route('/').get(getAllUsers).post(createUser);
router.patch('/:id/role', updateUserRole);

module.exports = router;
