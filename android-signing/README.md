# Android-Signatur

`debug-release.keystore` (Passwort `android`, Alias `railwaytycoon`) ist ein **öffentlicher
Community-Schlüssel**. Er sorgt nur dafür, dass alle CI-Builds dieselbe Signatur tragen und sich
neue APKs über alte installieren lassen. Er ist **nicht geheim** und nicht für den Play Store gedacht.

Eigener, geheimer Schlüssel: Repository → Settings → Secrets and variables → Actions:

* `ANDROID_KEYSTORE_B64` – Keystore als Base64 (`base64 -w0 release.jks`)
* `ANDROID_KEYSTORE_PASSWORD` – Passwort (Keystore und Schlüssel)
* `ANDROID_KEY_ALIAS` – Alias des Schlüssels

Sind die Secrets gesetzt, verwendet der Workflow sie automatisch. Beim Wechsel des Schlüssels muss
die App einmal deinstalliert werden (Android lehnt Updates mit anderer Signatur ab).
