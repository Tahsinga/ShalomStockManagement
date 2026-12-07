#!/usr/bin/env bash
# Makes a small copy (96px webp) of every product picture that has none yet. Needs: apt install webp
set -euo pipefail
M=/srv/apps/shalom/media
install -d -m 2750 -o app_shalom -g www-data "$M/product-thumbs"
for f in "$M"/product-images/*; do
  t="$M/product-thumbs/$(basename "$f").webp"
  [ -s "$t" ] || cwebp -quiet -q 75 -resize 96 0 "$f" -o "$t" || { rm -f "$t"; echo "skipped $(basename "$f")"; }
done
chown app_shalom:www-data "$M"/product-thumbs/*; chmod 640 "$M"/product-thumbs/*
echo "$(ls "$M/product-thumbs" | wc -l) thumbnails, $(du -sh "$M/product-thumbs" | cut -f1)"
