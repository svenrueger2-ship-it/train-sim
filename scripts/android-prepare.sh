#!/usr/bin/env bash
# Passt das von `npx cap add android` erzeugte Projekt an: Version, Querformat, Vollbild, Icons, Startbild.
set -euo pipefail
V="${1:?Version fehlt}"
IFS=. read -r MA MI PA <<<"${V%%-*}"
CODE=$((MA * 10000 + MI * 100 + PA))
A=android/app
sed -i -E "s/versionCode [0-9]+/versionCode ${CODE}/; s/versionName \"[^\"]*\"/versionName \"${V}\"/" $A/build.gradle
grep -E "versionCode|versionName" $A/build.gradle

# Querformat (Sensor), Bildschirm bleibt an
sed -i 's/android:name=".MainActivity"/android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"/' $A/src/main/AndroidManifest.xml
grep -q WAKE_LOCK $A/src/main/AndroidManifest.xml || sed -i 's#<uses-permission android:name="android.permission.INTERNET" />#<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.WAKE_LOCK" />#' $A/src/main/AndroidManifest.xml

# Vollbild ohne Statusleiste
sed -i '/<style name="AppTheme.NoActionBar"/,/<\/style>/ s#<item name="android:background">@null</item>#<item name="android:background">@null</item>\n        <item name="android:windowFullscreen">true</item>#' $A/src/main/res/values/styles.xml

# Icons
RES=$A/src/main/res
rm -rf $RES/mipmap-anydpi-v26
for d in build/android/mipmap-*; do cp "$d"/*.png "$RES/$(basename "$d")/"; done
find $RES -name 'ic_launcher_foreground.png' -delete

# Startbild: dunkler Hintergrund mit App-Icon statt Capacitor-Logo
find $RES -name 'splash.png' -delete
mkdir -p $RES/drawable
cat > $RES/drawable/splash.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item><color android:color="#0f1318"/></item>
    <item><bitmap android:gravity="center" android:src="@mipmap/ic_launcher"/></item>
</layer-list>
XML
echo "Android-Projekt vorbereitet: Version ${V} (Code ${CODE})"
