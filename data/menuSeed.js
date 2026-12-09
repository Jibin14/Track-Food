// Sample menu, inserted automatically when the menu collection is empty.
// Nutrition values are per serving and approximate.
const item = (name, category, price, emoji, [calories, protein, carbs, fat], tags, description, popular = false) => ({
    name, category, price, emoji, calories, protein, carbs, fat, tags, description, popular,
});

module.exports = [
    item('Paneer Tikka', 'Starters', 229, '🧀', [320, 22, 10, 21], ['veg', 'high-protein', 'gluten-free'],
        'Chargrilled cottage cheese marinated in yoghurt, ginger and tandoori spices.', true),
    item('Crispy Corn', 'Starters', 179, '🌽', [360, 7, 48, 16], ['veg', 'vegan', 'spicy'],
        'Golden fried sweet corn tossed with pepper, onion and chilli.'),
    item('Chicken 65', 'Starters', 259, '🍗', [420, 32, 14, 26], ['spicy', 'high-protein'],
        'Fiery South Indian fried chicken with curry leaves and red chilli.'),
    item('Hummus & Pita', 'Starters', 199, '🫓', [380, 12, 48, 15], ['veg', 'vegan'],
        'Creamy chickpea hummus with olive oil and warm pita triangles.'),

    item('Grilled Chicken Bowl', 'Bowls', 319, '🥗', [520, 42, 48, 16], ['high-protein', 'gluten-free'],
        'Herb grilled chicken, brown rice, greens, roasted veggies and mint yoghurt.', true),
    item('Quinoa Buddha Bowl', 'Bowls', 289, '🥙', [460, 16, 62, 17], ['veg', 'vegan', 'gluten-free'],
        'Quinoa, roasted chickpeas, avocado, beetroot and tahini dressing.'),
    item('Rajma Chawal Bowl', 'Bowls', 199, '🍛', [540, 18, 88, 11], ['veg', 'vegan', 'gluten-free'],
        'Slow-cooked kidney bean curry over steamed basmati rice.'),

    item('Classic Veg Burger', 'Burgers & Wraps', 189, '🍔', [480, 14, 58, 21], ['veg'],
        'Crispy vegetable patty, lettuce, tomato and house sauce in a toasted bun.'),
    item('Smash Chicken Burger', 'Burgers & Wraps', 279, '🍔', [690, 38, 48, 37], ['high-protein'],
        'Double smashed chicken patty, cheese, pickles and smoky mayo.', true),
    item('Falafel Wrap', 'Burgers & Wraps', 219, '🌯', [510, 17, 64, 20], ['veg', 'vegan'],
        'Falafel, hummus, crunchy salad and pickled onions in a soft wrap.'),

    item('Margherita Pizza', 'Pizza', 299, '🍕', [780, 30, 96, 28], ['veg'],
        'Tomato, fresh mozzarella and basil on a thin hand-stretched base.'),
    item('Chicken Tikka Pizza', 'Pizza', 379, '🍕', [880, 44, 92, 36], ['spicy', 'high-protein'],
        'Tandoori chicken tikka, onions, peppers and mozzarella.'),

    item('Butter Chicken with Naan', 'Mains', 349, '🍛', [820, 42, 64, 42], [],
        'Tandoor chicken in a rich tomato-butter gravy, with a buttered naan.', true),
    item('Dal Makhani with Rice', 'Mains', 269, '🍲', [640, 20, 86, 22], ['veg', 'gluten-free'],
        'Black lentils simmered overnight with butter and cream, with jeera rice.'),
    item('Grilled Fish & Veggies', 'Mains', 399, '🐟', [430, 40, 18, 20], ['high-protein', 'gluten-free'],
        'Lemon-pepper grilled fish fillet with sautéed seasonal vegetables.'),
    item('Masala Dosa', 'Mains', 159, '🥞', [470, 10, 70, 16], ['veg', 'vegan', 'gluten-free'],
        'Crispy rice crepe with spiced potato, sambar and coconut chutney.'),

    item('Gulab Jamun (2 pcs)', 'Desserts', 99, '🍡', [300, 4, 46, 12], ['veg'],
        'Warm milk dumplings soaked in cardamom sugar syrup.'),
    item('Chocolate Brownie', 'Desserts', 149, '🍫', [420, 5, 52, 22], ['veg'],
        'Fudgy dark chocolate brownie with a crackly top.'),
    item('Fresh Fruit Bowl', 'Desserts', 129, '🍓', [160, 2, 38, 1], ['veg', 'vegan', 'gluten-free'],
        'Seasonal cut fruit with a squeeze of lime and chaat masala.'),

    item('Fresh Lime Soda', 'Drinks', 79, '🍋', [90, 0, 23, 0], ['veg', 'vegan', 'gluten-free'],
        'Sweet, salted or mixed, made to order.'),
    item('Mango Lassi', 'Drinks', 119, '🥭', [260, 8, 44, 6], ['veg', 'gluten-free'],
        'Alphonso mango blended with chilled yoghurt.'),
    item('Cold Brew Coffee', 'Drinks', 149, '☕', [15, 1, 2, 0], ['veg', 'vegan', 'gluten-free'],
        '18-hour cold brew served over ice.'),
    item('Protein Smoothie', 'Drinks', 189, '🥤', [310, 28, 36, 6], ['veg', 'high-protein', 'gluten-free'],
        'Banana, peanut butter, oats and whey protein.'),
];
