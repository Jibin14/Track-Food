const User = require('../models/userModel');
const ErrorHandler = require('../utils/errorHandler');
const jwt = require('jsonwebtoken');
const sendToken = require('../utils/sendToken');
const shifts = require('../utils/shifts');

// POST /api/auth/register
exports.register = async (req, res, next) => {
    const { name, email, password } = req.body;

    const user = await User.create({ name, email, password });
    sendToken(user, 201, res);
};

// POST /api/auth/login
exports.login = async (req, res, next) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return next(new ErrorHandler('Please enter email and password', 400));
    }

    const user = await User.findOne({ email: String(email).toLowerCase() }).select('+password');

    // Same message for unknown email and wrong password, so emails can't be probed
    if (!user || !(await user.comparePassword(String(password)))) {
        return next(new ErrorHandler('Invalid email or password', 401));
    }

    // Logging in puts a delivery partner online: their login hours start now
    if (user.role === 'delivery') {
        await shifts.goOnline(user._id).catch((err) => console.error('Could not start shift:', err.message));
    }

    sendToken(user, 200, res);
};

// POST /api/auth/logout
exports.logout = async (req, res) => {
    // A delivery partner who logs out goes offline: their shift ends now
    const token = req.cookies?.token;
    if (token) {
        try {
            const { id } = jwt.verify(token, process.env.JWT_SECRET_KEY);
            const user = await User.findById(id).select('role');
            if (user?.role === 'delivery') await shifts.goOffline(user._id, 'logout');
        } catch { /* an invalid or expired token: nothing to end */ }
    }

    res.clearCookie('token', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
    });
    res.status(200).json({ success: true, message: 'Logged out' });
};

// GET /api/auth/me  (protected)
exports.getMe = (req, res) => {
    res.status(200).json({ success: true, user: req.user });
};

// PATCH /api/auth/me  (protected) - name, phone, saved address and nutrition goals
exports.updateMe = async (req, res) => {
    const { name, phone, address, goals } = req.body;
    const user = req.user;

    if (name !== undefined) user.name = name;
    if (phone !== undefined) user.phone = phone || undefined;
    if (address && typeof address === 'object') {
        for (const key of ['line1', 'city', 'pincode']) {
            if (address[key] !== undefined) user.set(`address.${key}`, address[key] || undefined);
        }
    }
    if (goals && typeof goals === 'object') {
        for (const key of ['calories', 'protein', 'carbs', 'fat']) {
            if (goals[key] !== undefined) user.set(`goals.${key}`, goals[key]);
        }
    }

    await user.save();
    res.status(200).json({ success: true, user });
};

// PATCH /api/auth/password  (protected)
exports.changePassword = async (req, res, next) => {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
        return next(new ErrorHandler('Please enter your current and new password', 400));
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!(await user.comparePassword(String(currentPassword)))) {
        return next(new ErrorHandler('Current password is incorrect', 401));
    }

    user.password = String(newPassword);
    await user.save();
    sendToken(user, 200, res);
};
