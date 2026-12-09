const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const SALT_ROUNDS = 10;

const goal = (label, def, max) => ({
    type: Number,
    default: def,
    min: [0, `${label} goal cannot be negative`],
    max: [max, `${label} goal cannot exceed ${max}`],
});

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Please enter your name'],
            trim: true,
            maxLength: [50, 'Name cannot exceed 50 characters'],
        },
        email: {
            type: String,
            required: [true, 'Please enter your email'],
            unique: true,
            lowercase: true,
            trim: true,
            match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
        },
        password: {
            type: String,
            required: [true, 'Please enter a password'],
            minLength: [8, 'Password must be at least 8 characters'],
            select: false, // never returned from queries unless asked for with .select('+password')
        },
        // Users can never change their own role. Admins change roles via PATCH /api/users/:id/role (Admin > Users), or use scripts/makeAdmin.js for the first admin
        role: {
            type: String,
            enum: ['user', 'delivery', 'admin'],
            default: 'user',
        },
        phone: {
            type: String,
            trim: true,
            match: [/^\+?[\d\s-]{7,16}$/, 'Please enter a valid phone number'],
        },
        address: {
            line1: { type: String, trim: true, maxLength: [200, 'Address is too long'] },
            city: { type: String, trim: true, maxLength: [60, 'City is too long'] },
            pincode: { type: String, trim: true, match: [/^[A-Za-z0-9 -]{3,10}$/, 'Please enter a valid PIN / postal code'] },
        },
        // Daily nutrition targets for the food tracker
        goals: {
            calories: goal('Calorie', 2000, 10000),
            protein: goal('Protein', 60, 500),
            carbs: goal('Carbs', 250, 1000),
            fat: goal('Fat', 70, 500),
        },
    },
    { timestamps: true }
);

// Hash the password whenever it is set or changed
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    this.password = await bcrypt.hash(this.password, SALT_ROUNDS);
});

userSchema.methods.comparePassword = function (enteredPassword) {
    return bcrypt.compare(enteredPassword, this.password);
};

userSchema.methods.getJWTToken = function () {
    return jwt.sign({ id: this._id }, process.env.JWT_SECRET_KEY, {
        expiresIn: process.env.JWT_EXPIRE || '7d',
    });
};

module.exports = mongoose.model('User', userSchema);
