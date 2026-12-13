import fs from 'fs';
import path from 'path';

const root = process.cwd();
const androidResDir = path.join(root, 'android', 'app', 'src', 'main', 'res');
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const buildGradlePath = path.join(root, 'android', 'app', 'build.gradle');
const icon512 = path.join(root, 'public', 'pwa-512x512.png');
const icon192 = path.join(root, 'public', 'pwa-192x192.png');

// 1. Copy SN CAD Reader Pro PNG app icons into all Android mipmap densities
if (fs.existsSync(androidResDir) && (fs.existsSync(icon512) || fs.existsSync(icon192))) {
  const srcIcon = fs.existsSync(icon512) ? icon512 : icon192;
  const mipmapDirs = [
    'mipmap-mdpi',
    'mipmap-hdpi',
    'mipmap-xhdpi',
    'mipmap-xxhdpi',
    'mipmap-xxxhdpi',
  ];

  // Remove default adaptive icon XMLs so Android displays our crisp SN CAD Reader Pro PNG icon
  const adaptiveDir = path.join(androidResDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(adaptiveDir)) {
    fs.rmSync(adaptiveDir, { recursive: true, force: true });
  }

  for (const dir of mipmapDirs) {
    const targetDir = path.join(androidResDir, dir);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.copyFileSync(srcIcon, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(srcIcon, path.join(targetDir, 'ic_launcher_round.png'));
    fs.copyFileSync(srcIcon, path.join(targetDir, 'ic_launcher_foreground.png'));
  }
  console.log('✓ Copied SN CAD Reader Pro launcher icons to Android mipmap folders.');
}

// 2. Inject File Manager / WhatsApp VIEW & SEND intent filters + Shortcut permission into AndroidManifest.xml
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');

  if (!xml.includes('INSTALL_SHORTCUT')) {
    xml = xml.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="com.android.launcher.permission.INSTALL_SHORTCUT" />`
    );
  }

  if (!xml.includes('SN_CAD_FILE_INTENT')) {
    const intentFilters = `
            <!-- SN_CAD_FILE_INTENT: Open PDF, DWG, DXF, 3D & Images from File Manager / WhatsApp -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="image/vnd.dxf" />
                <data android:mimeType="application/dxf" />
                <data android:mimeType="image/vnd.dwg" />
                <data android:mimeType="application/acad" />
                <data android:mimeType="application/octet-stream" />
                <data android:mimeType="image/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="image/*" />
                <data android:mimeType="application/octet-stream" />
            </intent-filter>
        </activity>`;

    xml = xml.replace('</activity>', intentFilters);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('✓ Updated AndroidManifest.xml with File Manager & WhatsApp intent filters.');
}

// 3. Configure versionCode, versionName, and optional release signing in android/app/build.gradle
if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  const versionCode = Number(process.env.ANDROID_VERSION_CODE || '1') || 1;
  const versionName = process.env.ANDROID_VERSION_NAME || '1.0.0';

  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);

  // Inject signingConfigs only when release keystore env vars are present
  if (
    process.env.KEYSTORE_PATH &&
    process.env.KEYSTORE_PASSWORD &&
    process.env.KEY_ALIAS &&
    process.env.KEY_PASSWORD &&
    !gradle.includes('signingConfigs')
  ) {
    const signingBlock = `
    signingConfigs {
        release {
            storeFile file(System.getenv("KEYSTORE_PATH"))
            storePassword System.getenv("KEYSTORE_PASSWORD")
            keyAlias System.getenv("KEY_ALIAS")
            keyPassword System.getenv("KEY_PASSWORD")
        }
    }
    buildTypes {`;
    gradle = gradle.replace('buildTypes {', signingBlock);
    gradle = gradle.replace(
      'minifyEnabled false',
      'minifyEnabled false\n            signingConfig signingConfigs.release'
    );
    console.log('✓ Configured release signing in android/app/build.gradle.');
  }

  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
  console.log(`✓ Set Android versionCode=${versionCode}, versionName=${versionName}.`);
}
