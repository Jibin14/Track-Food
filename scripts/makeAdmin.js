// Gives an existing user the admin role (the API never lets users change their own role).
// Usage: npm run make-admin -- someone@example.com
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../config/config.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../models/userModel');

const email = (process.argv[2] || '').toLowerCase().trim();

(async () => {
    if (!email) {
        console.error('Usage: npm run make-admin -- <email of a registered user>');
        process.exit(1);
    }
    await mongoose.connect(process.env.DB_URI, { serverSelectionTimeoutMS: 5000 });
    const user = await User.findOneAndUpdate({ email }, { $set: { role: 'admin' } }, { returnDocument: 'after' });
    if (!user) {
        console.error(`No user registered with ${email}. Register on the site first.`);
        process.exitCode = 1;
    } else {
        console.log(`${user.name} <${user.email}> is now an admin. Log out and back in to see the Admin page.`);
    }
    await mongoose.disconnect();
})().catch(async (err) => {
    console.error(err.message);
    await mongoose.disconnect();
    process.exit(1);
});
