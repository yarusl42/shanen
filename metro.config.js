const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Drizzle migrations are imported as .sql modules and inlined by Babel.
config.resolver.sourceExts.push('sql');

module.exports = config;
