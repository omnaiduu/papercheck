# The film at 1280x720, its poster and a contact sheet. Takes a few minutes.
set -e
cd "$(dirname "$0")"
B=/opt/pw-browsers/chromium
npx remotion render src/index.ts film out/raw.mp4 --scale=0.6666666666666666 --codec=h264 --crf=18 --muted --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
# ordinary video range and colours, which every phone and browser plays
ffmpeg -v error -y -i out/raw.mp4 -an -c:v libx264 -profile:v high -level 4.0 -vf "scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p" -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -map_metadata -1 -r 30 -crf 17 -preset slow -movflags +faststart out/papercheck.mp4
rm out/raw.mp4
npx remotion still src/index.ts poster out/poster.png --scale=0.6666666666666666 --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
ffmpeg -v error -y -i out/poster.png -c:v libwebp -quality 92 out/poster.webp
rm out/poster.png
# one frame a second
ffmpeg -v error -y -i out/papercheck.mp4 -vf "select='not(mod(n\,30))',scale=384:216,tile=6x9:padding=4:color=0x666666" -frames:v 1 -update 1 out/sheet.png
