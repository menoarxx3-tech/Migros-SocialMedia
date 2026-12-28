'use strict';
// npm run seed – regenerates the sample data (real data is not touched).
const db = require('../src/models/db');
require('../src/models/seed').seed();
console.log('Sample data created:', db.get('SELECT COUNT(*) sales FROM sales WHERE is_demo=1'));
db.close();
