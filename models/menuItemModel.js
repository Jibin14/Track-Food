const mongoose = require('mongoose');
const { categories, tags } = require('../config/appConfig');

const nutrient = (label) => ({
    type: Number,
    min: [0, `${label} cannot be negative`],
    default: 0,
});

const menuItemSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Please enter the item name'],
            trim: true,
            maxLength: [80, 'Name cannot exceed 80 characters'],
        },
        description: {
            type: String,
            trim: true,
            maxLength: [300, 'Description cannot exceed 300 characters'],
            default: '',
        },
        category: {
            type: String,
            required: [true, 'Please choose a category'],
            enum: { values: categories, message: `Category must be one of: ${categories.join(', ')}` },
        },
        price: {
            type: Number,
            required: [true, 'Please enter the price'],
            min: [0, 'Price cannot be negative'],
            max: [100000, 'Price is too high'],
        },
        emoji: {
            type: String,
            trim: true,
            maxLength: [8, 'Use a single emoji'],
            default: '🍽️',
        },
        tags: {
            type: [{ type: String, enum: { values: tags, message: `Tags must be from: ${tags.join(', ')}` } }],
            default: [],
        },
        // Nutrition per serving
        calories: { ...nutrient('Calories'), required: [true, 'Please enter the calories'] },
        protein: nutrient('Protein'),
        carbs: nutrient('Carbs'),
        fat: nutrient('Fat'),
        available: { type: Boolean, default: true },
        popular: { type: Boolean, default: false },
    },
    { timestamps: true }
);

module.exports = mongoose.model('MenuItem', menuItemSchema);
