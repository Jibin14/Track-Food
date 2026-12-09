const express = require('express');
const {
    createFood,
    getFoods,
    getSummary,
    getHistory,
    getFood,
    updateFood,
    deleteFood,
} = require('../controllers/foodController');
const { isAuthenticated } = require('../middleware/auth');

const router = express.Router();

// Every food route requires a logged-in user
router.use(isAuthenticated);

router.route('/').post(createFood).get(getFoods);
// Fixed paths go before /:id so "summary" / "history" aren't read as ids
router.get('/summary', getSummary);
router.get('/history', getHistory);
router.route('/:id').get(getFood).patch(updateFood).delete(deleteFood);

module.exports = router;
