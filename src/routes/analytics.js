'use strict';
const { Router } = require('express');
const c = require('../controllers/analytics');
const { need } = require('../middleware/auth');

const r = Router();
r.get('/analytics', c.analyticsPage);
r.get('/sales', c.salesPage);
r.get('/products', c.productsPage);
r.get('/inventory', c.inventoryPage);
r.get('/api/kpi', c.kpi);
r.get('/api/sales', c.sales);
r.get('/api/sales/export', need('data.export'), c.exportSales);
r.get('/api/inventory', c.inventory);
r.get('/api/forecast', c.forecast);
r.post('/api/advisor', c.advisor);
module.exports = r;
