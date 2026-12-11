const { withAndroidManifest, withMainApplication, withDangerousMod, withAppBuildGradle } = require('@expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function withAndroidUpdates(config) {
  config = withAppBuildGradle(config, (config) => {
    const marker = '// Timer release signing';
    if (!config.modResults.contents.includes(marker)) {
      config.modResults.contents += `
${marker}
def timerSigningFile = new File(System.getenv('TIMER_ANDROID_SIGNING_PROPERTIES') ?: new File(System.getProperty('user.home'), '.config/timer/android/signing.properties').path)
if (timerSigningFile.exists()) {
    def timerSigning = new Properties()
    timerSigningFile.withInputStream { timerSigning.load(it) }
    android.signingConfigs.create('timerRelease') {
        storeFile file(timerSigning['storeFile'])
        storePassword timerSigning['storePassword']
        keyAlias timerSigning['keyAlias']
        keyPassword timerSigning['keyPassword']
    }
    android.buildTypes.release.signingConfig = android.signingConfigs.timerRelease
} else if (gradle.startParameter.taskNames.any { it.toLowerCase().contains('release') }) {
    throw new GradleException('Missing Timer release signing configuration')
}
`;
    }
    return config;
  });
  config = withAndroidManifest(config, (config) => {
    ensureInstallPermission(config.modResults);
    const app = config.modResults.manifest.application[0];
    app.provider ??= [];
    if (!app.provider.some((p) => p.$['android:authorities'] === '${applicationId}.updates.provider')) {
      app.provider.push({ $: { 'android:name': 'androidx.core.content.FileProvider', 'android:authorities': '${applicationId}.updates.provider', 'android:exported': 'false', 'android:grantUriPermissions': 'true' }, 'meta-data': [{ $: { 'android:name': 'android.support.FILE_PROVIDER_PATHS', 'android:resource': '@xml/timer_update_paths' } }] });
    }
    return config;
  });
  config = withMainApplication(config, (config) => {
    if (config.modResults.language !== 'kt') throw new Error('Timer updates expects Kotlin MainApplication');
    if (!config.modResults.contents.includes('add(TimerUpdatePackage())')) {
      if (!config.modResults.contents.includes('PackageList(this).packages.apply {')) throw new Error('Cannot register Timer updates package');
      config.modResults.contents = config.modResults.contents.replace('PackageList(this).packages.apply {', 'PackageList(this).packages.apply {\n              add(TimerUpdatePackage())');
    }
    return config;
  });
  return withDangerousMod(config, ['android', async (config) => {
    const pkg = config.android.package;
    const base = path.join(config.modRequest.platformProjectRoot, 'app/src/main');
    const target = path.join(base, 'java', ...pkg.split('.'));
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, 'TimerUpdates.kt'), (await fs.readFile(path.join(__dirname, 'native/TimerUpdates.kt'), 'utf8')).replace('__PACKAGE__', pkg));
    await fs.mkdir(path.join(base, 'res/xml'), { recursive: true });
    await fs.writeFile(path.join(base, 'res/xml/timer_update_paths.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<paths><files-path name="timer_updates" path="updates/" /></paths>\n');
    return config;
  }]);
};

function ensureInstallPermission(manifest) {
  manifest.manifest['uses-permission'] ??= [];
  if (!manifest.manifest['uses-permission'].some((p) => p.$['android:name'] === 'android.permission.REQUEST_INSTALL_PACKAGES')) {
    manifest.manifest['uses-permission'].push({ $: { 'android:name': 'android.permission.REQUEST_INSTALL_PACKAGES' } });
  }
}
