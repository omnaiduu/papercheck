import { loadFont } from "@remotion/fonts";
import s400 from "@fontsource/geist-sans/files/geist-sans-latin-400-normal.woff2";
import s500 from "@fontsource/geist-sans/files/geist-sans-latin-500-normal.woff2";
import s700 from "@fontsource/geist-sans/files/geist-sans-latin-700-normal.woff2";
import m400 from "@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff2";
import m500 from "@fontsource/geist-mono/files/geist-mono-latin-500-normal.woff2";

for (const [url, weight] of [[s400, "400"], [s500, "500"], [s700, "700"]] as const) {
  loadFont({ family: "Geist", url, weight });
}
for (const [url, weight] of [[m400, "400"], [m500, "500"]] as const) {
  loadFont({ family: "Geist Mono", url, weight });
}
