import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

import { resolveBunExecutable } from "../lib/bun-executable.mjs"
import { readScenarioIds } from "./check.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, "../..")
const DATA_FILE = join(REPO_ROOT, "docs/regression/regression.json")
const ZONES_DIR = join(REPO_ROOT, "scripts/verify/zones")

const describeMatches = (output, regression) => {
  const lines = []
  for (const entry of regression.cases) {
    if (entry.execution !== "auto-unit" && entry.execution !== "auto-browser") continue
    if (!entry.location || !output.includes(entry.location)) continue
    lines.push(`${entry.id}（功能 ${entry.feature}）：${entry.title}`)
  }
  return lines
}

const main = () => {
  const bun = resolveBunExecutable()
  const regression = JSON.parse(readFileSync(DATA_FILE, "utf8"))
  const scenarios = readScenarioIds(ZONES_DIR)
  const steps = [
    ["校验回归清单", process.execPath, ["scripts/regression/check.mjs"]],
    ["构建 maduoduo 包", bun, ["run", "--cwd", "packages/maduoduo", "build"]],
    ["单元测试", bun, ["run", "test"]],
  ]
  if (scenarios.maduoduo.size) steps.push(["浏览器自动测试（码多多）", bun, ["run", "verify", "--", "maduoduo"]])
  else console.log("浏览器自动测试：还没有码多多场景，跳过")
  let failed = null
  for (const [name, command, args] of steps) {
    console.log(`\n▶ ${name}`)
    const result = spawnSync(command, args, { cwd: REPO_ROOT, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 })
    if (result.error) {
      failed = { name, output: String(result.error.message) }
      console.log(`无法执行：${failed.output}`)
      break
    }
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`
    if (output) process.stdout.write(output.endsWith("\n") ? output : `${output}\n`)
    if (result.status !== 0) {
      failed = { name, output }
      break
    }
  }
  if (!failed) {
    console.log("\n回归测试全部通过")
    return
  }
  console.log(`\n失败步骤：${failed.name}`)
  const matches = describeMatches(failed.output, regression)
  if (matches.length) {
    console.log("对应用例：")
    for (const line of matches) console.log(`  ${line}`)
  } else {
    console.log("没有匹配到具体用例，对照 docs/regression/功能与用例总表.md 查看受影响功能")
  }
  process.exitCode = 1
}

main()
