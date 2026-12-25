const path = require('path');

const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Drizzle migrations are imported as .sql modules and inlined by Babel.
config.resolver.sourceExts.push('sql');

const inWhisper = `${path.sep}node_modules${path.sep}whisper.rn${path.sep}`;
const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === 'safe-buffer' && context.originModulePath.includes(inWhisper)) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'src/lib/no-buffer.js') };
  }
  return (resolveRequest ?? context.resolveRequest)(context, name, platform);
};

module.exports = config;
