const path = require('path');
const express = require('express');
const app = express();
const cookieParse = require('cookie-parser');
const authRoutes = require('./routes/authRoutes');
const foodRoutes = require('./routes/foodRoutes');
const menuRoutes = require('./routes/menuRoutes');
const orderRoutes = require('./routes/orderRoutes');
const userRoutes = require('./routes/userRoutes');
const deliveryRoutes = require('./routes/deliveryRoutes');
const errorMiddleware = require('./middleware/error');
const ErrorHandler = require('./utils/errorHandler');
const appConfig = require('./config/appConfig');

app.use(express.urlencoded({extended:true}));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParse());

// The web UI (a single-page app in /public)
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/config', (req, res) => res.json({ success: true, config: appConfig }));
app.use('/api/auth', authRoutes);
app.use('/api/foods', foodRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/users', userRoutes);
app.use('/api/delivery', deliveryRoutes);

// Unknown API paths get a JSON 404 instead of an HTML page
app.use('/api', (req, res, next) => next(new ErrorHandler(`Route not found: ${req.method} ${req.originalUrl}`, 404)));

// Error handler goes last, after every route
app.use(errorMiddleware);

module.exports = app;
