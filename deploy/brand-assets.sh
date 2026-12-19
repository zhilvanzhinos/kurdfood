#!/usr/bin/env bash
# Package the supplied wide logo and square launcher art at platform sizes.
set -euo pipefail
logo=$(realpath "${1:?Supply the wide logo first}")
icon=$(realpath "${2:?Supply the square icon second}")
cd "$(dirname "$0")/.."
[[ $(identify -format '%[fx:w>2*h]' "$logo") == 1 ]]
[[ $(identify -format '%[fx:abs(w-h)<=2]' "$icon") == 1 ]]
mkdir -p customer/assets
convert "$logo" -resize '960x320>' -strip design/saqqez-logo.png
cp design/saqqez-logo.png customer/assets/saqqez-logo.png
for size in 192 512; do
  convert "$icon" -resize "${size}x${size}!" -strip "design/icon$size.png"
done
convert "$icon" -resize 432x432! -strip customer/android/app/src/main/res/drawable-nodpi/launcher_art.png
for item in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  size=${item#*:}
  convert "$icon" -resize "${size}x${size}!" -strip \
    "customer/android/app/src/main/res/mipmap-${item%:*}/ic_launcher.png"
done
