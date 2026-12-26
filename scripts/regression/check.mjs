import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path, { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import process from "node:process"

import { renderReport } from "./report.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, "../..")
const DATA_FILE = join(REPO_ROOT, "docs/regression/regression.json")
const REPORT_FILE = join(REPO_ROOT, "docs/regression/功能与用例总表.md")
const ZONES_DIR = join(REPO_ROOT, "scripts/verify/zones")

const FEATURE_KINDS = new Set(["added", "changed", "removed"])
const FEATURE_STATUSES = new Set(["migrated", "differs", "missing", "pending", "rejected"])
const CASE_EXECUTIONS = new Set(["auto-unit", "auto-browser", "manual", "pending"])
const MANUAL_FREQUENCIES = new Set(["每次同步", "发版前"])
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/
const FEATURE_ID_PATTERN = /^F\d{3}$/
const CASE_ID_PATTERN = /^T\d{3}$/

const isText = (value) => String(value) === value && value.trim().length > 0

const isString = (value) => String(value) === value

export const readScenarioIds = (zonesDir) => {
  const all = new Set()
  const maduoduo = new Set()
  for (const file of readdirSync(zonesDir).filter((name) => name.endsWith(".json")).sort()) {
    const zone = JSON.parse(readFileSync(join(zonesDir, file), "utf8"))
    for (const feature of zone.features ?? []) {
      for (const scenario of feature.scenarios ?? []) {
        const id = `${zone.zone}.${feature.id}.${scenario.id}`
        all.add(id)
        if (String(zone.zone).startsWith("maduoduo")) maduoduo.add(id)
      }
    }
  }
  return { all, maduoduo }
}

export const findProblems = (regression, lookups) => {
  const problems = []
  const source = regression !== null && String(regression) === "[object Object]" ? regression : {}
  if (!Array.isArray(source.features)) problems.push("features 必须是数组")
  if (!Array.isArray(source.cases)) problems.push("cases 必须是数组")
  const features = Array.isArray(source.features) ? source.features : []
  const cases = Array.isArray(source.cases) ? source.cases : []
  const featureById = new Map()
  const caseById = new Map()
  for (const feature of features) {
    const id = String(feature?.id ?? "")
    if (featureById.has(id)) problems.push(`功能编号重复：${id}`)
    featureById.set(id, feature)
  }
  for (const entry of cases) {
    const id = String(entry?.id ?? "")
    if (caseById.has(id)) problems.push(`用例编号重复：${id}`)
    caseById.set(id, entry)
  }
  for (const feature of features) {
    const label = `功能 ${String(feature?.id ?? "?")}`
    if (!isText(feature?.id) || !FEATURE_ID_PATTERN.test(feature.id)) problems.push(`${label}: id 必须是 F 加三位数字`)
    if (!isText(feature?.name)) problems.push(`${label}: 缺少 name`)
    if (!isText(feature?.behavior)) problems.push(`${label}: 缺少 behavior`)
    if (!FEATURE_KINDS.has(feature?.kind)) problems.push(`${label}: kind 必须是 added、changed、removed 之一`)
    if (!FEATURE_STATUSES.has(feature?.status)) problems.push(`${label}: status 不在允许值内`)
    if (!isString(feature?.evidence)) problems.push(`${label}: evidence 必须是字符串`)
    const commits = Array.isArray(feature?.commits) ? feature.commits : []
    if (!commits.length) problems.push(`${label}: commits 至少有一个`)
    for (const commit of commits) {
      if (!COMMIT_PATTERN.test(String(commit))) problems.push(`${label}: commit ${String(commit)} 不是 7 到 40 位小写十六进制`)
    }
    const linked = Array.isArray(feature?.cases) ? feature.cases : []
    if (!linked.length) problems.push(`${label}: 至少绑定一条用例`)
    const seen = new Set()
    for (const caseId of linked) {
      if (seen.has(caseId)) problems.push(`${label}: 用例 ${caseId} 重复绑定`)
      seen.add(caseId)
      const entry = caseById.get(caseId)
      if (!entry) problems.push(`${label}: 绑定的用例 ${caseId} 不存在`)
      else if (entry.feature !== feature.id) problems.push(`${label}: 用例 ${caseId} 的 feature 写的是 ${String(entry.feature)}`)
    }
  }
  const autoBrowserLocations = new Set()
  for (const entry of cases) {
    const label = `用例 ${String(entry?.id ?? "?")}`
    if (!isText(entry?.id) || !CASE_ID_PATTERN.test(entry.id)) problems.push(`${label}: id 必须是 T 加三位数字`)
    if (!isText(entry?.title)) problems.push(`${label}: 缺少 title`)
    if (!isText(entry?.expected)) problems.push(`${label}: 缺少 expected`)
    const steps = Array.isArray(entry?.steps) ? entry.steps : []
    if (!steps.length || !steps.every(isText)) problems.push(`${label}: steps 至少一条且都是非空字符串`)
    if (!isString(entry?.location)) problems.push(`${label}: location 必须是字符串`)
    if (!isString(entry?.reason)) problems.push(`${label}: reason 必须是字符串`)
    if (!isString(entry?.frequency)) problems.push(`${label}: frequency 必须是字符串`)
    const owner = featureById.get(entry?.feature)
    if (!owner) problems.push(`${label}: feature ${String(entry?.feature)} 不存在`)
    else if (!(Array.isArray(owner.cases) ? owner.cases : []).includes(entry.id)) problems.push(`${label}: 没有被功能 ${owner.id} 的 cases 引用`)
    if (!CASE_EXECUTIONS.has(entry?.execution)) problems.push(`${label}: execution 不在允许值内`)
    else if (entry.execution === "auto-unit") {
      if (!isText(entry.location)) problems.push(`${label}: 自动单元测试必须填 location`)
      else if (!lookups.fileExists(entry.location)) problems.push(`${label}: 单元测试文件不存在 ${entry.location}`)
    } else if (entry.execution === "auto-browser") {
      if (!isText(entry.location)) problems.push(`${label}: 自动浏览器测试必须填 location`)
      else {
        autoBrowserLocations.add(entry.location)
        if (!lookups.scenarioIds.has(entry.location)) problems.push(`${label}: 浏览器场景不存在 ${entry.location}`)
      }
    } else if (entry.execution === "manual") {
      if (!isText(entry.reason)) problems.push(`${label}: 手工用例必须写 reason`)
      if (!MANUAL_FREQUENCIES.has(entry.frequency)) problems.push(`${label}: 手工用例 frequency 必须是 每次同步 或 发版前`)
    } else if (entry.execution === "pending") {
      if (!isText(entry.reason)) problems.push(`${label}: 待迁移用例必须写 reason`)
    }
  }
  for (const scenarioId of lookups.maduoduoScenarioIds) {
    if (!autoBrowserLocations.has(scenarioId)) problems.push(`码多多浏览器场景 ${scenarioId} 没有绑定到任何自动用例`)
  }
  return problems
}

export const isInsideRoot = (root, candidate, pathApi = path) => {
  const inside = pathApi.relative(root, candidate)
  return inside.length > 0 && !inside.startsWith("..") && !pathApi.isAbsolute(inside)
}

const repoFileExists = (relativePath) => {
  const full = resolve(REPO_ROOT, relativePath)
  if (!isInsideRoot(REPO_ROOT, full)) return false
  return existsSync(full) && statSync(full).isFile()
}

const main = () => {
  const regression = JSON.parse(readFileSync(DATA_FILE, "utf8"))
  const scenarios = readScenarioIds(ZONES_DIR)
  const problems = findProblems(regression, {
    fileExists: repoFileExists,
    scenarioIds: scenarios.all,
    maduoduoScenarioIds: scenarios.maduoduo,
  })
  const expected = renderReport(regression)
  const actual = existsSync(REPORT_FILE) ? readFileSync(REPORT_FILE, "utf8") : ""
  if (actual !== expected) problems.push("功能与用例总表.md 与 regression.json 不一致，运行 bun run regression:report 重新生成")
  if (problems.length) {
    for (const problem of problems) console.log(`问题：${problem}`)
    console.log(`校验未通过：${problems.length} 个问题`)
    process.exitCode = 1
    return
  }
  const featureCount = Array.isArray(regression.features) ? regression.features.length : 0
  const caseCount = Array.isArray(regression.cases) ? regression.cases.length : 0
  console.log(`回归清单校验通过：${featureCount} 条功能，${caseCount} 条用例`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
