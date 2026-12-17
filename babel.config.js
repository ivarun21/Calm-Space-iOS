module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      'react-native-reanimated/plugin',
    ],
    env: {
      production: {
        // Strip console.log/debug/info from the release JS bundle so no
        // private data can reach device logs. warn/error stay: the app
        // logger (lib/logger.ts) already sanitizes those in production.
        plugins: [['transform-remove-console', { exclude: ['error', 'warn'] }]],
      },
    },
  };
};
