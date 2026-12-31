# ./render.sh         the film, its poster and a contact sheet (a few minutes)
# ./render.sh clips   the four short loops for the post, with posters and contact sheets
set -e
cd "$(dirname "$0")"
B=/opt/pw-browsers/chromium
SCALE=0.6666666666666666

# video NAME CRF OUT.mp4
video() {
  npx remotion render src/index.ts "$1" out/raw.mp4 --scale=$SCALE --codec=h264 --crf=18 --muted --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
  # ordinary video range and colours, which every phone and browser plays
  ffmpeg -v error -y -i out/raw.mp4 -an -c:v libx264 -profile:v high -level 4.0 -vf "scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p" -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -map_metadata -1 -r 30 -crf "$2" -preset slow -movflags +faststart "$3"
  rm out/raw.mp4
}

# poster ID FRAME QUALITY OUT.webp
poster() {
  npx remotion still src/index.ts "$1" out/poster.png --frame="$2" --scale=$SCALE --browser-executable=$B --chrome-mode=chrome-for-testing --log=warn
  ffmpeg -v error -y -i out/poster.png -c:v libwebp -quality "$3" "$4"
  rm out/poster.png
}

mkdir -p out
if [ "$1" = clips ]; then
  if [ ! -f public/fold-receipt.png ]; then
    echo "The clip 'fold' needs the receipt photo at video/public/fold-receipt.png (not in the repository)." >&2
    exit 1
  fi
  mkdir -p out/clips
  # name, poster frame, rows of the contact sheet (4 frames a second, 6 across)
  for clip in desks:270:8 doubt:117:8 fold:252:7 chat:186:10; do
    IFS=: read -r id frame rows <<< "$clip"
    out=out/clips/papercheck-$id
    video "$id" 20 $out.mp4
    poster "$id" "$frame" 86 $out.webp
    ffmpeg -v error -y -i $out.mp4 -vf "fps=4,scale=330:186,tile=6x$rows:padding=4:color=0x666666" -frames:v 1 -update 1 $out-sheet.png
  done
else
  video film 17 out/papercheck.mp4
  poster poster 0 92 out/poster.webp
  # one frame a second
  ffmpeg -v error -y -i out/papercheck.mp4 -vf "select='not(mod(n\,30))',scale=384:216,tile=6x9:padding=4:color=0x666666" -frames:v 1 -update 1 out/sheet.png
fi
