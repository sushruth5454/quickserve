declare const require: (moduleName: string) => unknown;
declare const __dirname: string;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const fs = require('fs') as {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string, encoding: 'utf8'): string;
  readdirSync(directory: string): string[];
};
const path = require('path') as { resolve(...parts: string[]): string; join(...parts: string[]): string };
const { execFileSync } = require('child_process') as {
  execFileSync(file: string, args: string[], options: { cwd: string; encoding: 'utf8' }): string;
};
const crypto = require('crypto') as {
  createHash(algorithm: string): { update(data: string): { digest(encoding: 'hex'): string } };
};
const identity = require('../../../native-identity') as {
  applyCandidateIdentity(appJson: Json, release: Json, geometry: Json, options?: Json): Json;
  applyPlayProductionIdentity(appJson: Json, release: Json, geometry: Json, options?: Json): Json;
  verifyNativeAssets(repoRoot: string): { path: string; ok: boolean; problems: string[] }[];
};

const appDir = path.resolve(__dirname, '../../..');
const repoRoot = path.resolve(appDir, '..');
const readJson = (file: string): Json => JSON.parse(fs.readFileSync(file, 'utf8'));
const appJson = readJson(path.join(appDir, 'app.json'));
const easJson = readJson(path.join(appDir, 'eas.json'));
const release = readJson(path.join(appDir, 'native-release.json'));
const geometry = readJson(path.join(appDir, 'assets', 'brand', 'launch-geometry.json'));
const workflow = (name: string) => fs.readFileSync(path.join(repoRoot, '.github', 'workflows', name), 'utf8');

const withProject = (): Json => ({
  expo: { ...appJson.expo, extra: { eas: { projectId: '00000000-0000-4000-8000-000000000000' } } },
});

describe('production native identity is unchanged by the Oorva candidate', () => {
  it('keeps the committed app.json byte-identical (Expo Go and publish-app read it unchanged)', () => {
    const committed = execFileSync('git', ['show', 'HEAD:app/app.json'], { cwd: repoRoot, encoding: 'utf8' });
    const sha = crypto.createHash('sha256').update(committed).digest('hex');
    expect(sha).toBe('62b18caea5879afcde0a5a979e46e1687a4abfbe435ee422d31bc0f896b612b6');
  });

  it('keeps the existing app.json identity, assets, runtime and update settings', () => {
    const expo = appJson.expo;
    expect(expo.name).toBe('QuickServe');
    expect(expo.slug).toBe('quickserve');
    expect(expo.scheme).toBe('quickserve');
    expect(expo.icon).toBe('./assets/icon.png');
    expect(expo.ios.bundleIdentifier).toBe('com.quickserve.app');
    expect(expo.android.package).toBe('com.quickserve.app');
    expect(expo.android.adaptiveIcon).toEqual({
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    });
    expect(expo.web.favicon).toBe('./assets/favicon.png');
    expect(expo.plugins).toEqual(expect.arrayContaining(['expo-notifications']));
    expect(JSON.stringify(expo.plugins)).not.toContain('expo-splash-screen');
    expect(expo.splash).toBeUndefined();
    expect(expo.runtimeVersion).toBeUndefined();
    expect(expo.updates).toBeUndefined();
    expect(expo.extra).toBeUndefined();
  });

  it('is not rewritten by a dynamic app config, and leaves existing EAS profiles and workflows alone', () => {
    expect(fs.readdirSync(appDir).filter((file) => file.startsWith('app.config.'))).toEqual([]);
    expect(easJson.build.development).toEqual({ distribution: 'internal', android: { buildType: 'apk' }, environment: 'development' });
    expect(easJson.build.preview).toEqual({ distribution: 'internal', android: { buildType: 'apk' }, environment: 'preview' });
    expect(easJson.build.production).toEqual({
      autoIncrement: true,
      android: { buildType: 'app-bundle' },
      environment: 'production',
      channel: 'production',
      env: { APP_VARIANT: 'production' },
    });
    const buildApk = workflow('build-apk.yml');
    const publishApp = workflow('publish-app.yml');
    expect(buildApk).toContain('APK_RUNTIME: apk-1');
    expect(buildApk).toContain('channel: "apk"');
    expect(publishApp).toContain('cfg.expo.runtimeVersion = "apk-1"');
    expect(publishApp).toContain('--branch apk');
    for (const text of [buildApk, publishApp]) {
      expect(text).not.toMatch(/oorva/i);
      expect(text).not.toContain('native-identity');
    }
  });
});

describe('Oorva candidate identity', () => {
  const candidate = release.candidate;
  const input = withProject();
  const snapshot = JSON.stringify(input);
  const output = identity.applyCandidateIdentity(input, release, geometry, { sourceSha: 'abc123', requireProjectId: true });
  const expo = output.expo;

  it('is isolated from production identity, runtime and update channel', () => {
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(expo.name).toBe('Oorva');
    expect(expo.slug).toBe('quickserve');
    expect(expo.android.package).toBe('com.quickserve.app.oorva');
    expect(expo.ios.bundleIdentifier).toBe('com.quickserve.app.oorva');
    expect(expo.android.package).not.toBe(release.production.androidPackage);
    expect(expo.scheme).toBe('oorva-candidate');
    expect(expo.runtimeVersion).toBe('oorva-candidate-1');
    expect(expo.runtimeVersion).not.toBe(release.production.androidRuntimeVersion);
    expect(expo.updates.url).toBe('https://u.expo.dev/00000000-0000-4000-8000-000000000000');
    expect(expo.extra.appVariant).toBe('oorva-candidate');
    expect(expo.extra.nativeRelease).toEqual({
      variant: 'oorva-candidate',
      runtimeVersion: 'oorva-candidate-1',
      channel: 'oorva-candidate',
      sourceSha: 'abc123',
    });
    expect(candidate.channel).toBe('oorva-candidate');
    expect([release.production.androidChannel, release.production.expoGoUpdateBranch]).not.toContain(candidate.channel);
    expect(candidate.platforms).toEqual(['android']);
    expect(candidate.iosStatus).toMatch(/^NOT VERIFIED/);
  });

  it('wires the approved native assets and keeps their files present', () => {
    const base = './assets/brand/native';
    expect(expo.icon).toBe(`${base}/icon.png`);
    expect(expo.android.adaptiveIcon).toEqual({
      backgroundColor: '#006D77',
      foregroundImage: `${base}/android-icon-foreground.png`,
      backgroundImage: `${base}/android-icon-background.png`,
      monochromeImage: `${base}/android-icon-monochrome.png`,
    });
    expect(expo.web.favicon).toBe(`${base}/favicon.png`);
    const plugins: [string, Json][] = expo.plugins.filter(Array.isArray);
    expect(plugins.find(([name]) => name === 'expo-splash-screen')?.[1]).toEqual({
      backgroundColor: '#FFFFFF',
      image: `${base}/splash-icon.png`,
      imageWidth: 160,
      resizeMode: 'contain',
      dark: { backgroundColor: '#0C1B21', image: `${base}/splash-icon-dark.png` },
    });
    expect(plugins.find(([name]) => name === 'expo-notifications')?.[1]).toEqual({
      icon: `${base}/notification-icon.png`,
      color: '#006D77',
    });
    expect(expo.plugins.filter((plugin: unknown) => (Array.isArray(plugin) ? plugin[0] : plugin) === 'expo-notifications')).toHaveLength(1);
    const files = [expo.icon, expo.web.favicon, ...Object.values(expo.android.adaptiveIcon).filter((v) => String(v).startsWith('./'))];
    for (const file of [...files, `${base}/splash-icon.png`, `${base}/splash-icon-dark.png`, `${base}/notification-icon.png`]) {
      expect(fs.existsSync(path.join(appDir, String(file)))).toBe(true);
    }
  });

  it('shows Oorva in permission copy while keeping existing plugins and permissions', () => {
    expect(JSON.stringify(expo.ios.infoPlist)).not.toContain('QuickServe');
    expect(JSON.stringify(expo.plugins)).not.toContain('QuickServe');
    expect(expo.ios.infoPlist.NSCameraUsageDescription).toContain('Oorva');
    expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(expo.android.permissions).toEqual(appJson.expo.android.permissions);
    const names = expo.plugins.map((plugin: unknown) => (Array.isArray(plugin) ? plugin[0] : plugin));
    for (const existing of appJson.expo.plugins.map((plugin: unknown) => (Array.isArray(plugin) ? plugin[0] : plugin))) {
      expect(names).toContain(existing);
    }
  });

  it('requires an EAS project id when applied for a build', () => {
    expect(() => identity.applyCandidateIdentity(appJson, release, geometry, { requireProjectId: true })).toThrow('projectId');
  });

  it('matches the shared launch geometry', () => {
    expect(geometry.imageWidth).toBe(160);
    expect(geometry.resizeMode).toBe('contain');
    expect(geometry.light.backgroundColor).toBe('#FFFFFF');
    expect(geometry.dark.backgroundColor).toBe('#0C1B21');
  });
});

describe('Oorva candidate build isolation', () => {
  it('adds only the isolated candidate EAS profiles', () => {
    expect(Object.keys(easJson.build).sort()).toEqual(
      ['development', 'oorva-candidate', 'oorva-review-android', 'preview', 'production'],
    );
    expect(easJson.build['oorva-candidate']).toEqual({
      distribution: 'internal',
      android: { buildType: 'apk' },
      environment: 'preview',
      channel: 'oorva-candidate',
      env: { APP_VARIANT: 'oorva-candidate' },
    });
    expect(easJson.build['oorva-review-android']).toEqual({ extends: 'oorva-candidate' });
  });

  it('builds only on manual dispatch or the dedicated candidate branch, never from main', () => {
    const text = workflow('build-oorva-candidate.yml');
    expect(text).toMatch(/^on:\n  workflow_dispatch:/m);
    expect(text).toContain("  push:\n    branches: ['candidate/oorva-o33']\n");
    expect(text).not.toMatch(/^\s+(pull_request|schedule):/m);
    expect(text.match(/^\s+push:/gm)).toHaveLength(1);
    expect(text).toContain('refs/heads/main');
    expect(text).toContain("inputs.action != 'update'");
    expect(text).toContain('--profile oorva-candidate');
    expect(text).toContain('eas update --branch "$RELEASE_BRANCH"');
    expect(text).toContain('node native-identity.js apply');
    expect(text).not.toContain('--branch apk');
    expect(text).not.toContain('--profile preview');
  });

  it('verifies every approved native PNG against the brand manifest', () => {
    const rows = identity.verifyNativeAssets(repoRoot);
    expect(rows.map((row) => row.path).sort()).toEqual([
      'app/assets/brand/native/android-icon-background.png',
      'app/assets/brand/native/android-icon-foreground.png',
      'app/assets/brand/native/android-icon-monochrome.png',
      'app/assets/brand/native/favicon.png',
      'app/assets/brand/native/icon.png',
      'app/assets/brand/native/notification-icon.png',
      'app/assets/brand/native/splash-icon-dark.png',
      'app/assets/brand/native/splash-icon.png',
    ]);
    expect(rows.filter((row) => !row.ok)).toEqual([]);
  });
});

describe('Oorva Play production identity', () => {
  const play = release.playProduction;
  const input = withProject();
  const snapshot = JSON.stringify(input);
  const output = identity.applyPlayProductionIdentity(input, release, geometry, { sourceSha: 'abc123', requireProjectId: true });
  const expo = output.expo;

  it('is applied to a copy, not to the committed app.json', () => {
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(appJson.expo.name).toBe('QuickServe');
  });

  it('uses the permanent Oorva identity, production runtime and channel', () => {
    expect(expo.name).toBe('Oorva');
    expect(expo.android.package).toBe('com.oorva.app');
    expect(expo.ios.bundleIdentifier).toBe('com.oorva.app');
    expect(expo.scheme).toEqual(['oorva', 'quickserve']);
    expect(expo.runtimeVersion).toBe('oorva-production-1');
    expect(expo.updates.url).toBe('https://u.expo.dev/00000000-0000-4000-8000-000000000000');
    expect(expo.extra.appVariant).toBe('production');
    expect(expo.extra.nativeRelease).toEqual({
      variant: 'production',
      runtimeVersion: 'oorva-production-1',
      channel: 'production',
      sourceSha: 'abc123',
    });
    expect(play.channel).toBe('production');
    expect(play.easBuildProfile).toBe('production');
    expect(play.platforms).toEqual(['android']);
    expect(play.iosStatus).toMatch(/^NOT VERIFIED/);
  });

  it('is isolated from the candidate, apk and Expo Go identities', () => {
    expect(expo.runtimeVersion).not.toBe(release.candidate.runtimeVersion);
    expect(expo.runtimeVersion).not.toBe(release.production.androidRuntimeVersion);
    expect(expo.extra.nativeRelease.channel).not.toBe(release.candidate.channel);
    expect(expo.extra.nativeRelease.channel).not.toBe(release.production.androidChannel);
    expect(expo.extra.nativeRelease.channel).not.toBe(release.production.expoGoUpdateBranch);
    expect(expo.android.package).not.toBe(release.production.androidPackage);
    expect(expo.android.package).not.toBe(release.candidate.androidPackage);
  });

  it('wires the approved native assets and keeps the permission list unchanged', () => {
    const base = './assets/brand/native';
    expect(expo.icon).toBe(`${base}/icon.png`);
    expect(expo.web.favicon).toBe(`${base}/favicon.png`);
    expect(expo.android.adaptiveIcon.foregroundImage).toBe(`${base}/android-icon-foreground.png`);
    expect(expo.android.permissions).toEqual(appJson.expo.android.permissions);
  });

  it('requires an EAS project id when applied for a build', () => {
    expect(() => identity.applyPlayProductionIdentity(appJson, release, geometry, { requireProjectId: true })).toThrow('projectId');
  });
});

describe('Oorva production AAB workflow', () => {
  const text = workflow('build-production-aab.yml');

  it('runs only on manual dispatch, from main, in the production environment', () => {
    expect(text).toMatch(/^on:\n  workflow_dispatch:\n/m);
    expect(text).not.toMatch(/^\s+(push|pull_request|schedule):/m);
    expect(text).toContain('refs/heads/main');
    expect(text).toMatch(/^\s+environment: production$/m);
  });

  it('builds the production profile and never submits or publishes an update', () => {
    expect(text).toContain('--profile production --non-interactive');
    expect(text).toContain('node native-identity.js apply app.json --variant production');
    expect(text).toMatch(/APP_VARIANT: production/);
    expect(text).not.toMatch(/eas\s+(submit|update)/);
    expect(text).not.toContain('wmeqpfcaeamweizhkkxq');
  });

  it('gates on the generated Android project targeting and compiling against API 36', () => {
    expect(text).toContain('npx expo prebuild --platform android --no-install');
    expect(text).toContain('API gate passed: targetSdk and compileSdk are 36');
  });

  it('refuses demo or test flags in the production build', () => {
    expect(text).toContain('EXPO_PUBLIC_FORCE_TEST_LOCATION EXPO_PUBLIC_DEMO_CITY EXPO_PUBLIC_DEMO_PAYMENT');
  });
});
