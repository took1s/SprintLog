#!/usr/bin/env bash
# Startet die Debug-App auf einem Emulator: Oberfläche geladen? Zurück-Taste beendet nicht? Kein Absturz?
set -euo pipefail

APP=com.took1s.sprintlog
APK=android/app/build/outputs/apk/debug/app-debug.apk
IMAGE="system-images;android-36;google_apis;x86_64"
OUT=smoke
SDK="${ANDROID_HOME:?}"
export PATH="$SDK/platform-tools:$SDK/emulator:$SDK/cmdline-tools/latest/bin:$PATH"
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$OUT" "$ANDROID_AVD_HOME"

# Hardware-Beschleunigung für den Runner freigeben
sudo chmod 666 /dev/kvm

(yes || true) | sdkmanager --install emulator platform-tools "$IMAGE" > "$OUT/sdk.txt"
echo no | avdmanager create avd --force -n smoke -k "$IMAGE" -d pixel_6
emulator -avd smoke -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$OUT/emulator.txt" 2>&1 &
finish() { adb logcat -d > "$OUT/logcat.txt" 2>/dev/null || true; adb emu kill >/dev/null 2>&1 || true; }
trap finish EXIT

timeout 300 adb wait-for-device
timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 3; done'
adb shell settings put global window_animation_scale 0
adb install "$APK"
adb logcat -c
adb shell am start -W -n "$APP/.MainActivity"

# Anmeldeseite muss geladen sein: Eingabefeld in der WebView, Brücke zur App da
pid=$(adb shell pidof "$APP" | tr -d '\r')
[ -n "$pid" ] || { echo "::error::Die App läuft nicht"; exit 1; }
adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid"
page() { node .github/scripts/android_page.mjs "$1"; }
if ! page wait; then
  adb exec-out screencap -p > "$OUT/light.png"
  page errors || true
  adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime|sprintlog" | grep -v AppsFilter | tail -60 || true
  echo "::error::Die Oberfläche ist auf dem Emulator nicht erschienen"; exit 1
fi
adb exec-out screencap -p > "$OUT/light.png"

adb shell cmd uimode night yes
sleep 4
adb exec-out screencap -p > "$OUT/dark.png"
page state

# Zurück-Taste mit offenem Fenster: schließt nur das Fenster, die App bleibt vorne
in_front() { adb shell dumpsys activity activities | grep -E 'topResumedActivity|ResumedActivity:' | grep "$APP" > /dev/null; }
page open | grep -q '"dialogs":1'
adb shell input keyevent KEYCODE_BACK
sleep 2
page state | grep -q '"dialogs":0' || { echo "::error::Zurück hat das Fenster nicht geschlossen"; exit 1; }
in_front || { echo "::error::Zurück mit offenem Fenster hat die App verlassen"; exit 1; }

# Zurück-Taste ohne Fenster: App geht in den Hintergrund, der Prozess lebt weiter
adb shell input keyevent KEYCODE_BACK
sleep 3
adb exec-out screencap -p > "$OUT/after-back.png"
[ -n "$pid" ] && [ "$(adb shell pidof "$APP" | tr -d '\r')" = "$pid" ] || { echo "::error::Die App wurde durch Zurück beendet"; exit 1; }
if in_front; then
  echo "::error::Zurück ohne offenes Fenster hat die App nicht in den Hintergrund gelegt"; exit 1
fi

if adb logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime: Process: $APP"; then echo "::error::Absturz im Log"; exit 1; fi
echo "::notice title=Android::App startet, Oberfläche geladen, Zurück-Taste in Ordnung"
