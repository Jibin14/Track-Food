const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const ErrorHandler = require('../utils/errorHandler');

// Lets the request through only with a valid JWT, from the `token` cookie
// or an `Authorization: Bearer <token>` header. Sets req.user.
exports.isAuthenticated = async (req, res, next) => {
    let token = req.cookies?.token;

    const header = req.headers.authorization;
    if (!token && header && header.startsWith('Bearer ')) {
        token = header.slice(7);
    }

    if (!token) {
        return next(new ErrorHandler('Please log in to access this resource', 401));
    }

    // Throws JsonWebTokenError / TokenExpiredError, handled in middleware/error.js
    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);

    const user = await User.findById(decoded.id);
    if (!user) {
        return next(new ErrorHandler('User no longer exists', 401));
    }

    req.user = user;
    next();
};

// Use after isAuthenticated: authorizeRoles('admin')
exports.authorizeRoles = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return next(new ErrorHandler('You are not allowed to access this resource', 403));
    }
    next();
};
