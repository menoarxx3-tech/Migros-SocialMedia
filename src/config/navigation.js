'use strict';
module.exports = [
  { group: 'Workspace', items: [
    { id: 'dashboard', href: '/', icon: 'layout-dashboard', label: 'Overview' }, { id: 'assistant', href: '/assistant', icon: 'bot', label: 'AI Assistant' }] },
  { group: 'Marketing', items: [
    { id: 'marketing', href: '/marketing', icon: 'sparkles', label: 'AI Marketing Studio' }, { id: 'social', href: '/social', icon: 'share-2', label: 'Social Media Manager' },
    { id: 'campaigns', href: '/campaigns', icon: 'megaphone', label: 'Campaign Manager' }, { id: 'support', href: '/support', icon: 'headset', label: 'Customer Support AI' }] },
  { group: 'Intelligence', items: [
    { id: 'analytics', href: '/analytics', icon: 'chart-no-axes-combined', label: 'KPI & Business Intelligence' }, { id: 'sales', href: '/sales', icon: 'banknote', label: 'Sales Analytics' },
    { id: 'products', href: '/products', icon: 'package', label: 'Product Analytics' }, { id: 'inventory', href: '/inventory', icon: 'warehouse', label: 'Stock & Forecasting' },
    { id: 'competitors', href: '/competitors', icon: 'radar', label: 'Competitor Intelligence' }] },
  { group: 'Operations', items: [
    { id: 'reports', href: '/reports', icon: 'file-text', label: 'Reports & Documents' }, { id: 'automation', href: '/automation', icon: 'workflow', label: 'Automation Center' },
    { id: 'ai', href: '/ai', icon: 'cpu', label: 'AI Models & API' }, { id: 'data', href: '/data', icon: 'database', label: 'Local Data Center' }, { id: 'settings', href: '/settings', icon: 'settings', label: 'Settings' }] },
];
