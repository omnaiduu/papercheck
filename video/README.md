# The papercheck demo film

A silent 54 second film made with Remotion, 1280x720, for omnaidu.com. All papers are drawn in
React and belong to an invented company.

```bash
npm ci
npm run studio   # preview
npm run render   # out/papercheck.mp4, out/poster.webp, out/sheet.png (a few minutes)
./render.sh clips  # out/clips/: the loops desks, doubt, fold and chat
```

`render.sh` uses the Chromium at `/opt/pw-browsers/chromium`; change `B` elsewhere.
The test numbers in the film (13 of 30, 0 of 30) come from the project's own test on
computer-made order sets.

The loop `fold` shows a receipt photo (CORD, CC BY 4.0, edited) that is not in this repository:
put it at `public/fold-receipt.png` (git-ignored) before `./render.sh clips`.
