const Food = require('../models/foodModel');
const ErrorHandler = require('../utils/errorHandler');

// Fields a client may set. `user` is never taken from the request body.
const EDITABLE_FIELDS = ['name', 'mealType', 'calories', 'protein', 'carbs', 'fat', 'eatenAt'];

const pickEditable = (body = {}) => {
    const fields = {};
    for (const key of EDITABLE_FIELDS) {
        if (body[key] !== undefined) fields[key] = body[key];
    }
    return fields;
};

const DAY_MS = 24 * 60 * 60 * 1000;

// Turns the query string into an eatenAt range.
// ?date=YYYY-MM-DD selects that whole day (UTC); ?from= / ?to= take any ISO date-time
// so a client can send its own local-day boundaries. Throws a 400 on bad input.
const dateRangeFrom = (query) => {
    const { date, from, to } = query;
    const range = {};

    if (date !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
            throw new ErrorHandler('date must be in YYYY-MM-DD format', 400);
        }
        const start = new Date(`${date}T00:00:00Z`);
        range.$gte = start;
        range.$lt = new Date(start.getTime() + DAY_MS);
        return range;
    }

    for (const [key, op] of [['from', '$gte'], ['to', '$lte']]) {
        const value = key === 'from' ? from : to;
        if (value === undefined) continue;
        const parsed = new Date(value);
        if (typeof value !== 'string' || Number.isNaN(parsed.getTime())) {
            throw new ErrorHandler(`${key} must be a valid date`, 400);
        }
        range[op] = parsed;
    }
    return Object.keys(range).length ? range : null;
};

const findOwnFood = async (req) => {
    const food = await Food.findOne({ _id: req.params.id, user: req.user._id });
    if (!food) {
        throw new ErrorHandler('Food entry not found', 404);
    }
    return food;
};

// POST /api/foods
exports.createFood = async (req, res) => {
    const food = await Food.create({ ...pickEditable(req.body), user: req.user._id });
    res.status(201).json({ success: true, food });
};

// GET /api/foods?date=YYYY-MM-DD | ?from=&to=  [&mealType=lunch] [&page=1&limit=50]
exports.getFoods = async (req, res) => {
    const filter = { user: req.user._id };

    const range = dateRangeFrom(req.query);
    if (range) filter.eatenAt = range;

    if (req.query.mealType !== undefined) {
        if (!Food.MEAL_TYPES.includes(req.query.mealType)) {
            throw new ErrorHandler(`mealType must be one of: ${Food.MEAL_TYPES.join(', ')}`, 400);
        }
        filter.mealType = req.query.mealType;
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const [foods, total] = await Promise.all([
        Food.find(filter).sort({ eatenAt: -1 }).skip((page - 1) * limit).limit(limit),
        Food.countDocuments(filter),
    ]);

    res.status(200).json({ success: true, total, page, limit, count: foods.length, foods });
};

// GET /api/foods/summary?date=YYYY-MM-DD | ?from=&to=
// Totals for the period, overall and per meal type
exports.getSummary = async (req, res) => {
    const range = dateRangeFrom(req.query);
    if (!range) {
        throw new ErrorHandler('Provide date (YYYY-MM-DD) or from/to', 400);
    }

    const byMeal = await Food.aggregate([
        { $match: { user: req.user._id, eatenAt: range } },
        {
            $group: {
                _id: '$mealType',
                entries: { $sum: 1 },
                calories: { $sum: '$calories' },
                protein: { $sum: '$protein' },
                carbs: { $sum: '$carbs' },
                fat: { $sum: '$fat' },
            },
        },
    ]);

    const empty = () => ({ entries: 0, calories: 0, protein: 0, carbs: 0, fat: 0 });
    const totals = empty();
    const meals = Object.fromEntries(Food.MEAL_TYPES.map((m) => [m, empty()]));

    for (const { _id, ...sums } of byMeal) {
        meals[_id] = sums;
        for (const key of Object.keys(totals)) totals[key] += sums[key];
    }

    res.status(200).json({ success: true, range: { from: range.$gte, to: range.$lt || range.$lte }, totals, meals });
};

// GET /api/foods/history?days=7&tz=Asia/Kolkata
// Daily totals for the last N days (including today), grouped by day in the given time zone.
// Days with nothing logged are included with zeros so charts need no gap-filling.
exports.getHistory = async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);
    const tz = req.query.tz === undefined ? 'UTC' : req.query.tz;

    let dayKey;
    try {
        if (typeof tz !== 'string') throw new Error();
        // en-CA formats dates as YYYY-MM-DD, the same shape $dateToString produces below
        const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
        dayKey = (d) => fmt.format(d);
    } catch {
        throw new ErrorHandler('tz must be a valid IANA time zone, e.g. Asia/Kolkata', 400);
    }

    const now = Date.now();
    const keys = [];
    for (let i = days - 1; i >= 0; i--) keys.push(dayKey(new Date(now - i * DAY_MS)));

    const rows = await Food.aggregate([
        // One extra day of margin covers any time zone offset; the key filter below trims it
        { $match: { user: req.user._id, eatenAt: { $gte: new Date(now - (days + 1) * DAY_MS) } } },
        {
            $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$eatenAt', timezone: tz } },
                entries: { $sum: 1 },
                calories: { $sum: '$calories' },
                protein: { $sum: '$protein' },
                carbs: { $sum: '$carbs' },
                fat: { $sum: '$fat' },
            },
        },
    ]);

    const byDay = new Map(rows.map(({ _id, ...sums }) => [_id, sums]));
    const history = keys.map((date) => ({
        date,
        ...(byDay.get(date) || { entries: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }),
    }));

    res.status(200).json({ success: true, tz, days, history });
};

// GET /api/foods/:id
exports.getFood =async (req, res) => {
    const food = await findOwnFood(req);
    res.status(200).json({ success: true, food });
};

// PATCH /api/foods/:id
exports.updateFood = async (req, res) => {
    const food = await findOwnFood(req);
    food.set(pickEditable(req.body));
    await food.save(); // runs schema validation on the changed fields
    res.status(200).json({ success: true, food });
};

// DELETE /api/foods/:id
exports.deleteFood = async (req, res) => {
    const food = await findOwnFood(req);
    await food.deleteOne();
    res.status(200).json({ success: true, message: 'Food entry deleted' });
};
