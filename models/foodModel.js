const mongoose = require('mongoose');
const { mealTypes: MEAL_TYPES } = require('../config/appConfig');

const nutrient = (label) => ({
    type: Number,
    min: [0, `${label} cannot be negative`],
    default: 0,
});

const foodSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        name: {
            type: String,
            required: [true, 'Please enter the food name'],
            trim: true,
            maxLength: [100, 'Food name cannot exceed 100 characters'],
        },
        mealType: {
            type: String,
            enum: {
                values: MEAL_TYPES,
                message: `Meal type must be one of: ${MEAL_TYPES.join(', ')}`,
            },
            default: 'snack',
        },
        // Nutrition values are totals for this entry (not per 100g)
        calories: {
            type: Number,
            required: [true, 'Please enter the calories'],
            min: [0, 'Calories cannot be negative'],
        },
        protein: nutrient('Protein'),
        carbs: nutrient('Carbs'),
        fat: nutrient('Fat'),
        eatenAt: {
            type: Date,
            default: Date.now,
        },
        // Set when the entry was created from an order
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Order',
        },
    },
    { timestamps: true }
);

// Listing a user's entries by date is the main query
foodSchema.index({ user: 1, eatenAt: -1 });

module.exports = mongoose.model('Food', foodSchema);
module.exports.MEAL_TYPES = MEAL_TYPES;
