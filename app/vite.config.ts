import { resolve } from "node:path"
import { cloudflare } from "@cloudflare/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// `npm run dev` runs everything on this computer: saved answers in place of the real model, no account needed.
export default defineConfig(({ mode }) => ({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    cloudflare({ remoteBindings: mode === "remote" }),
    {
      // The free plan takes a Worker of 3 MB, zipped
      name: "small-worker",
      configEnvironment: (name) => (name === "client" ? undefined : { build: { minify: true } }),
    },
  ],
  resolve: { alias: { "@": resolve(import.meta.dirname, "./src"), "@shared": resolve(import.meta.dirname, "./shared") } },
}))
