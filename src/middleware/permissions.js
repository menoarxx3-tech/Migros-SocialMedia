'use strict';
const settings = require('../services/storage/settings');

const PERMISSIONS = {
  'ai.use': 'Use AI Assistant and AI tools',
  'ai.manage': 'Manage AI providers and models',
  'marketing.write': 'Create marketing content and calendar',
  'social.write': 'Manage social accounts and posts',
  'campaigns.write': 'Manage campaigns',
  'support.write': 'Answer customers and manage knowledge',
  'data.import': 'Import business data',
  'data.export': 'Export data and create reports',
  'data.manage': 'Backups, storage and data mode',
  'competitors.write': 'Manage competitor data',
  'automation.manage': 'Manage automations',
  'settings.manage': 'Application settings and brands',
  'users.manage': 'Users and roles',
};
const ROLES = {
  admin: 'Administrator', ai_manager: 'AI Manager', marketing_manager: 'Marketing Manager', analyst: 'Analyst', viewer: 'Viewer',
};
const DEFAULTS = {
  ai_manager: ['ai.use', 'ai.manage', 'marketing.write', 'support.write', 'data.export', 'automation.manage'],
  marketing_manager: ['ai.use', 'marketing.write', 'social.write', 'campaigns.write', 'support.write', 'data.export', 'competitors.write'],
  analyst: ['ai.use', 'data.import', 'data.export', 'competitors.write'],
  viewer: [],
};

const roleMatrix = () => ({ ...DEFAULTS, ...(settings.load().roles || {}), admin: Object.keys(PERMISSIONS) });
const can = (user, perm) => !!user && (roleMatrix()[user.role] || []).includes(perm);

module.exports = { PERMISSIONS, ROLES, roleMatrix, can };
