const mongoose = require('mongoose');
const MenuItem = require('../models/menuItemModel');
const menuSeed = require('../data/menuSeed');

// Fill an empty menu with the sample items so the shop works on first run
const seedMenuIfEmpty = async () => {
    const count = await MenuItem.estimatedDocumentCount();
    if (count === 0) {
        await MenuItem.insertMany(menuSeed);
        console.log(`menu was empty: added ${menuSeed.length} sample items`);
    }
};

const dataBase = ()=>{
    mongoose.connect(process.env.DB_URI).then(async (data)=>{
        console.log(`data base is connected with ${data.connection.host}`);
        await seedMenuIfEmpty();
    }).catch((err)=>{
        console.log(err);

    })
}
module.exports = dataBase;
