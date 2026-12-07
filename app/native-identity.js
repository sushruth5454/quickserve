'use strict';

// O33 isolated native identity candidate. Pure transform of the production app.json into the
// "oorva-candidate" variant, used only by build-oorva-candidate.yml. app.json itself is never
// edited here, so existing installs, the apk/preview channels and publish-app.yml are untouched.
//
//   node native-identity.js apply  <app.json> [--source-sha <sha>]   (rewrites the file in place)
//   node native-identity.js verify-assets                            (checks approved native PNGs)

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NATIVE_DIR = './assets/brand/native';
const BRAND_BACKGROUND = '#006D77';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function rebrand(text, name) {
  return typeof text === 'string' ? text.replace(/QuickServe/g, name) : text;
}

function rebrandObject(object, name) {
  const out = {};
  for (const [key, value] of Object.entries(object)) out[key] = rebrand(value, name);
  return out;
}

function pluginName(plugin) {
  return Array.isArray(plugin) ? plugin[0] : plugin;
}

function splashPlugin(geometry) {
  return [
    'expo-splash-screen',
    {
      backgroundColor: geometry.light.backgroundColor,
      image: `${NATIVE_DIR}/splash-icon.png`,
      imageWidth: geometry.imageWidth,
      resizeMode: geometry.resizeMode,
      dark: {
        backgroundColor: geometry.dark.backgroundColor,
        image: `${NATIVE_DIR}/splash-icon-dark.png`,
      },
    },
  ];
}

// The candidate reads the approved bytes in assets/brand/native directly; it never overwrites the
// production assets/icon.png, splash-icon.png, etc. (D07b copies them at cutover).
function applyIdentity(appJson, identity, geometry, options = {}) {
  const name = identity.name;
  const config = clone(appJson);
  const expo = config.expo;

  expo.name = name;
  expo.scheme = identity.scheme;
  expo.icon = `${NATIVE_DIR}/icon.png`;
  expo.runtimeVersion = identity.runtimeVersion;

  const projectId = expo.extra && expo.extra.eas && expo.extra.eas.projectId;
  if (projectId) expo.updates = { url: `https://u.expo.dev/${projectId}` };
  else if (options.requireProjectId) throw new Error('No EAS projectId in app.json; run eas init first');

  expo.ios = {
    ...expo.ios,
    bundleIdentifier: identity.iosBundleIdentifier,
    infoPlist: rebrandObject((expo.ios && expo.ios.infoPlist) || {}, name),
  };

  expo.android = {
    ...expo.android,
    package: identity.androidPackage,
    adaptiveIcon: {
      backgroundColor: BRAND_BACKGROUND,
      foregroundImage: `${NATIVE_DIR}/android-icon-foreground.png`,
      backgroundImage: `${NATIVE_DIR}/android-icon-background.png`,
      monochromeImage: `${NATIVE_DIR}/android-icon-monochrome.png`,
    },
  };

  expo.web = { ...expo.web, favicon: `${NATIVE_DIR}/favicon.png` };

  const plugins = [];
  for (const plugin of expo.plugins || []) {
    const pluginId = pluginName(plugin);
    if (pluginId === 'expo-splash-screen') continue;
    if (pluginId === 'expo-notifications') continue;
    plugins.push(Array.isArray(plugin) ? [plugin[0], rebrandObject(plugin[1] || {}, name)] : plugin);
  }
  plugins.push(splashPlugin(geometry));
  plugins.push(['expo-notifications', { icon: `${NATIVE_DIR}/notification-icon.png`, color: BRAND_BACKGROUND }]);
  expo.plugins = plugins;

  expo.extra = {
    ...expo.extra,
    appVariant: identity.variant,
    nativeRelease: {
      variant: identity.variant,
      runtimeVersion: identity.runtimeVersion,
      channel: identity.channel,
      sourceSha: options.sourceSha || null,
    },
  };
  return config;
}

function applyCandidateIdentity(appJson, release, geometry, options = {}) {
  return applyIdentity(appJson, release.candidate, geometry, options);
}

function applyPlayProductionIdentity(appJson, release, geometry, options = {}) {
  return applyIdentity(appJson, release.playProduction, geometry, options);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const PNG_SIGNATURE = '89504e470d0a1a0a';
const PNG_COLOR_TYPES = { 0: 'gray', 2: 'rgb', 3: 'palette', 4: 'gray-alpha', 6: 'rgba' };

function pngInfo(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) throw new Error(`${file} is not a PNG`);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: PNG_COLOR_TYPES[bytes[25]] || String(bytes[25]),
  };
}

// Compares each approved native PNG against its manifest entry (path, sha256, canvas).
function verifyNativeAssets(repoRoot) {
  const manifest = readJson(path.join(repoRoot, 'app', 'assets', 'brand', 'manifest.json'));
  const rows = [];
  for (const entry of manifest.files) {
    const exported = entry.export;
    if (!exported.path.startsWith('app/assets/brand/native/')) continue;
    const file = path.join(repoRoot, exported.path);
    const actual = { sha256: sha256(file), ...pngInfo(file) };
    const problems = [];
    if (actual.sha256 !== exported.sha256) problems.push('sha256 mismatch');
    if (actual.width !== exported.canvas.width || actual.height !== exported.canvas.height) problems.push('canvas mismatch');
    if (entry.alpha === 'opaque' && actual.colorType !== 'rgb' && actual.colorType !== 'rgba') problems.push('unexpected colour type');
    rows.push({
      path: exported.path,
      role: exported.role,
      expected: { sha256: exported.sha256, width: exported.canvas.width, height: exported.canvas.height, alpha: entry.alpha },
      actual,
      ok: problems.length === 0,
      problems,
    });
  }
  return rows;
}

function main(argv) {
  const [command, ...rest] = argv;
  const appDir = __dirname;
  if (command === 'apply') {
    const target = rest[0];
    const shaIndex = rest.indexOf('--source-sha');
    const sourceSha = shaIndex >= 0 ? rest[shaIndex + 1] : process.env.GITHUB_SHA;
    const variantIndex = rest.indexOf('--variant');
    const variant = variantIndex >= 0 ? rest[variantIndex + 1] : 'candidate';
    const apply = { candidate: applyCandidateIdentity, production: applyPlayProductionIdentity }[variant];
    if (!apply) {
      console.error(`unknown --variant ${variant}; expected candidate or production`);
      return 2;
    }
    const release = readJson(path.join(appDir, 'native-release.json'));
    const geometry = readJson(path.join(appDir, 'assets', 'brand', 'launch-geometry.json'));
    const next = apply(readJson(target), release, geometry, { requireProjectId: true, sourceSha });
    fs.writeFileSync(target, JSON.stringify(next, null, 2) + '\n');
    console.log(`Applied ${next.expo.extra.appVariant} identity to ${target}`);
    return 0;
  }
  if (command === 'verify-assets') {
    const rows = verifyNativeAssets(path.resolve(appDir, '..'));
    console.log(JSON.stringify(rows, null, 2));
    return rows.length === 8 && rows.every((row) => row.ok) ? 0 : 1;
  }
  console.error('usage: native-identity.js apply <app.json> [--variant candidate|production] [--source-sha <sha>] | verify-assets');
  return 2;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { applyCandidateIdentity, applyPlayProductionIdentity, verifyNativeAssets };
