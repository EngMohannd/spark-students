#!/bin/bash
set -e
cd "$(dirname "$0")"
SDK=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf out && mkdir -p out/cls
cp "$1" assets/index.html
mkdir -p out/stub && javac --release 8 -nowarn -cp $SDK -d out/stub stubs/android/webkit/*.java 2>&1 | grep -v 'Picked up' || true
javac --release 8 -nowarn -cp $SDK:out/stub -d out/cls src/org/spark/students/*.java 2>&1 | grep -vE "Picked up|warning: \[options\]|^[0-9]+ warnings?$" || true
dalvik-exchange --dex --output=out/classes.dex out/cls 2>&1 | grep -v "Picked up" || true
aapt package -f -M AndroidManifest.xml -S res -A assets -I $SDK -F out/unsigned.apk 2>&1 | grep -v "Picked up" || true
(cd out && zip -q unsigned.apk classes.dex)
zipalign -f 4 out/unsigned.apk out/aligned.apk
apksigner sign --ks ../spark-release.jks --ks-pass pass:$(cat ../ks.pass) --key-pass pass:$(cat ../ks.pass) --out out/spark.apk out/aligned.apk 2>&1 | grep -v "Picked up" || true
apksigner verify out/spark.apk 2>&1 | grep -v "Picked up" && test -f out/spark.apk && echo VERIFIED
ls -la out/spark.apk
