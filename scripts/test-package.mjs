import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const [tarball, ...extraArgs] = process.argv.slice(2)
// biome-ignore lint/suspicious/noUndeclaredEnvVars: npm provides its CLI path when running this script directly.
const npm = process.env.npm_execpath
if (!tarball || extraArgs.length || !npm) {
  throw new Error("Usage: npm run test:package -- <tarball>")
}

const packageJson = JSON.parse(
  readFileSync(new URL("../packages/npm-starter/package.json", import.meta.url), "utf8"),
)
const packageSpecifier = JSON.stringify(packageJson.name)
const tsc = fileURLToPath(
  new URL("../packages/npm-starter/node_modules/typescript/bin/tsc", import.meta.url),
)
const consumer = mkdtempSync(join(tmpdir(), "npm-starter-smoke-"))

try {
  const options = { cwd: consumer, stdio: "inherit" }
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true }))
  // The consumer install has its own script policy and does not use the workspace's npm config.
  const installEnv = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.toLowerCase().startsWith("npm_config_")),
  )
  execFileSync(
    process.execPath,
    [
      npm,
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--no-package-lock",
      "--cache",
      join(consumer, ".npm-cache"),
      resolve(tarball),
    ],
    { ...options, env: installEnv },
  )

  execFileSync(
    process.execPath,
    ["--input-type=module", "-e", `import ${packageSpecifier}`],
    options,
  )
  execFileSync(
    process.execPath,
    [
      "--input-type=commonjs",
      "-e",
      `const { strictEqual } = require("node:assert")
       const { extname } = require("node:path")
       const entry = require.resolve(${packageSpecifier})
       strictEqual(extname(entry), ".cjs", "Expected require() to resolve the CommonJS build")
       require(${packageSpecifier})`,
    ],
    options,
  )

  writeFileSync(join(consumer, "import.mts"), `export * from ${packageSpecifier}\n`)
  writeFileSync(
    join(consumer, "require.cts"),
    `import sdk = require(${packageSpecifier})\nexport = sdk\n`,
  )
  execFileSync(
    process.execPath,
    [tsc, "--module", "nodenext", "--strict", "--noEmit", "import.mts", "require.cts"],
    options,
  )
  console.log("Package smoke test passed for ESM, CommonJS, and TypeScript declarations.")
} finally {
  rmSync(consumer, { recursive: true, force: true })
}
