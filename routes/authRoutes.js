const express = require('express');
const { register, login, logout, getMe, updateMe, changePassword } = require('../controllers/authController');
const { isAuthenticated } = require('../middleware/auth');

const router = express.Router();

router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);
router.route('/me').get(isAuthenticated, getMe).patch(isAuthenticated, updateMe);
router.patch('/password', isAuthenticated, changePassword);

module.exports = router;
