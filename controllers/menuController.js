const MenuItem = require('../models/menuItemModel');
const ErrorHandler = require('../utils/errorHandler');

const EDITABLE_FIELDS = [
    'name', 'description', 'category', 'price', 'emoji', 'tags',
    'calories', 'protein', 'carbs', 'fat', 'available', 'popular',
];

const pickEditable = (body = {}) => {
    const fields = {};
    for (const key of EDITABLE_FIELDS) {
        if (body[key] !== undefined) fields[key] = body[key];
    }
    return fields;
};

// GET /api/menu  (public) - whole menu, including sold-out items so the UI can show them
exports.getMenu = async (req, res) => {
    const items = await MenuItem.find().sort({ category: 1, name: 1 });
    res.status(200).json({ success: true, count: items.length, items });
};

// GET /api/menu/:id  (public)
exports.getMenuItem = async (req, res) => {
    const item = await MenuItem.findById(req.params.id);
    if (!item) throw new ErrorHandler('Menu item not found', 404);
    res.status(200).json({ success: true, item });
};

// POST /api/menu  (admin)
exports.createMenuItem = async (req, res) => {
    const item = await MenuItem.create(pickEditable(req.body));
    res.status(201).json({ success: true, item });
};

// PATCH /api/menu/:id  (admin)
exports.updateMenuItem = async (req, res) => {
    const item = await MenuItem.findById(req.params.id);
    if (!item) throw new ErrorHandler('Menu item not found', 404);
    item.set(pickEditable(req.body));
    await item.save();
    res.status(200).json({ success: true, item });
};

// DELETE /api/menu/:id  (admin) - past orders keep their own copy of the item
exports.deleteMenuItem = async (req, res) => {
    const item = await MenuItem.findById(req.params.id);
    if (!item) throw new ErrorHandler('Menu item not found', 404);
    await item.deleteOne();
    res.status(200).json({ success: true, message: 'Menu item deleted' });
};
