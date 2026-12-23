// Test build only. Expo hard-codes Platform.OS as "web"; make the app's own code take its iPhone paths.
const path = require('path');
const upstream = require(process.env.CRAFTFOLIO_E2E_TRANSFORMER);
const root = path.join(__dirname, '..');

module.exports = {
  ...upstream,
  transform(args) {
    const file = path.resolve(root, args.filename);
    const appCode = file.startsWith(path.join(root, 'src')) || file === path.join(root, 'App.tsx');
    return upstream.transform(appCode ? { ...args, src: args.src.replace(/\bPlatform\.OS\b/g, '("ios" as string)') } : args);
  },
};
