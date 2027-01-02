/** `npm run check`: everything that must pass before a change is done. Works on a fresh checkout. */
import { spawn } from "node:child_process"

/** Runs one tool. Its output is kept together and printed when it ends. */
const run = (command) =>
  new Promise((done) => {
    const start = Date.now()
    const output = []
    const child = spawn(`npx --no-install ${command}`, { shell: true })
    child.stdout.on("data", (x) => output.push(x))
    child.stderr.on("data", (x) => output.push(x))
    child.on("close", (code) => {
      const seconds = ((Date.now() - start) / 1000).toFixed(1)
      process.stdout.write(Buffer.concat(output))
      console.log(
        `\n${code === 0 ? "passed" : "FAILED"}: ${command} (${seconds} s)\n`
      )
      done(code === 0)
    })
  })

// The build comes first: it writes the types of the bindings, which the type check and the lint read
let passed = await run("cf build")
if (passed) {
  passed = (await Promise.all(["tsc -b", "oxlint", "eslint ."].map(run))).every(
    Boolean
  )
  // The tests run alone, because they use every processor themselves
  passed = (await run("vitest run --testTimeout=30000")) && passed
}
process.exit(passed ? 0 : 1)
