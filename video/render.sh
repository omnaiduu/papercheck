# The film at 1280x720, its poster and a contact sheet. Takes a few minutes.
set -e
cd "$(dirname "$0")"
B=/opt/pw-browsers/chromium
npx remotion render src/index.ts film out/raw.mp4 --scale=0.6666666666666666 --codec=h264 --crf=18 --muted --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
ffmpeg -v error -y -i out/raw.mp4 -c copy -an -movflags +faststart out/papercheck.mp4
rm out/raw.mp4
npx remotion still src/index.ts poster out/poster.png --scale=0.6666666666666666 --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
ffmpeg -v error -y -i out/poster.png -c:v libwebp -quality 92 out/poster.webp
rm out/poster.png
# one frame a second
ffmpeg -v error -y -i out/papercheck.mp4 -vf "select='not(mod(n\,30))',scale=384:216,tile=6x9:padding=4:color=0x666666" -frames:v 1 -update 1 out/sheet.png
