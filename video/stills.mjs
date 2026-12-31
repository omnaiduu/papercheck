// node stills.mjs out/stills 30 60 90   (frame numbers; "poster" renders the poster)
// COMP=desks node stills.mjs out/stills 30   (frames of one of the short clips)
const film = process.env.COMP ?? "film";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition, openBrowser } from "@remotion/renderer";

const [dir, ...frames] = process.argv.slice(2);
const browserExecutable = "/opt/pw-browsers/chromium";
const serveUrl = await bundle({ entryPoint: new URL("src/index.ts", import.meta.url).pathname, outDir: new URL("build", import.meta.url).pathname });
const puppeteerInstance = await openBrowser("chrome", { browserExecutable, chromeMode: "chrome-for-testing" });
for (const id of [film, "poster"]) {
  const wanted = frames.filter((f) => (id === "poster") === (f === "poster"));
  if (!wanted.length) continue;
  const composition = await selectComposition({ serveUrl, id, puppeteerInstance, browserExecutable });
  for (const f of wanted) {
    await renderStill({ serveUrl, composition, frame: id === film ? Number(f) : 0, output: `${dir}/${id === film ? String(f).padStart(4, "0") : "poster"}.png`, scale: 2 / 3, puppeteerInstance, browserExecutable });
  }
}
await puppeteerInstance.close({ silent: true });
