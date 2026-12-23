const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// The browser test build (npm run e2e:build) swaps phone-only modules for the stand-ins in
// e2e/shims. App Store and Play builds never set CRAFTFOLIO_E2E, so they never see them.
if (process.env.CRAFTFOLIO_E2E === '1') {
  process.env.CRAFTFOLIO_E2E_TRANSFORMER = config.transformer.babelTransformerPath;
  config.transformer.babelTransformerPath = path.join(__dirname, 'e2e', 'transformer.js');
  config.cacheVersion = 'craftfolio-e2e';
  const shims = path.join(__dirname, 'e2e', 'shims');
  const map = {
    'react-native': 'react-native.tsx',
    'react-native-safe-area-context': 'safe-area.ts',
    'expo-secure-store': 'expo-secure-store.ts',
    'expo-file-system': 'expo-file-system.ts',
    'expo-image-picker': 'expo-image-picker.ts',
    'expo-image-manipulator': 'expo-image-manipulator.ts',
    'expo-haptics': 'expo-haptics.ts',
    'expo-apple-authentication': 'expo-apple-authentication.tsx',
    'react-native-purchases': 'react-native-purchases.ts',
    '@react-native-community/datetimepicker': 'datetimepicker.tsx',
  };
  const appCode = (file) => file.startsWith(path.join(__dirname, 'src')) || file === path.join(__dirname, 'App.tsx');
  const previous = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, name, platform) => {
    if (platform === 'web' && appCode(context.originModulePath)) {
      if (map[name]) return { type: 'sourceFile', filePath: path.join(shims, map[name]) };
      // Expo's Babel preset rewrites react-native imports to individual react-native-web files.
      if (/^react-native-web\/dist\/(index|exports\/(Platform|Alert|Share|Linking))$/.test(name)) {
        const file = name.endsWith('/index') ? 'react-native.tsx' : `rn-${name.split('/').pop()}.ts`;
        return { type: 'sourceFile', filePath: path.join(shims, file) };
      }
    }
    return (previous ?? context.resolveRequest)(context, name, platform);
  };
}

module.exports = config;
