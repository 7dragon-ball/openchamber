import assert from "node:assert/strict"
import { win32 } from "node:path"
import { test } from "node:test"

import { findProblems, isInsideRoot } from "./check.mjs"
import { renderReport } from "./report.mjs"

const validRegression = () => ({
  features: [{
    id: "F001",
    name: "示例功能",
    kind: "added",
    commits: ["bcdb288b"],
    behavior: "用户能看到的行为",
    status: "migrated",
    evidence: "packages/maduoduo",
    cases: ["T001"],
  }],
  cases: [{
    id: "T001",
    feature: "F001",
    title: "示例用例",
    steps: ["打开应用"],
    expected: "页面正常",
    execution: "auto-unit",
    location: "packages/maduoduo/src/shared/brand.test.ts",
    reason: "",
    frequency: "",
  }],
})

const lookups = (overrides = {}) => ({
  fileExists: () => true,
  scenarioIds: new Set(),
  maduoduoScenarioIds: new Set(),
  ...overrides,
})

test("a complete entry passes", () => {
  assert.deepEqual(findProblems(validRegression(), lookups()), [])
})

test("a feature needs at least one bound case", () => {
  const regression = validRegression()
  regression.features[0].cases = []
  assert.ok(findProblems(regression, lookups()).some((problem) => problem.includes("至少绑定一条用例")))
})

test("a bound case must exist and point back to its feature", () => {
  const regression = validRegression()
  regression.features[0].cases = ["T999"]
  assert.ok(findProblems(regression, lookups()).some((problem) => problem.includes("用例 T999 不存在")))
  regression.features[0].cases = ["T001"]
  regression.cases[0].feature = "F002"
  assert.ok(findProblems(regression, lookups()).some((problem) => problem.includes("feature 写的是 F002")))
})

test("an auto-unit case must point to an existing test file", () => {
  const regression = validRegression()
  regression.cases[0].location = "packages/maduoduo/src/missing.test.ts"
  const problems = findProblems(regression, lookups({ fileExists: () => false }))
  assert.ok(problems.some((problem) => problem.includes("单元测试文件不存在")))
})

test("an auto-browser case must point to an existing scenario", () => {
  const regression = validRegression()
  regression.cases[0].execution = "auto-browser"
  regression.cases[0].location = "maduoduo.brand.title"
  const problems = findProblems(regression, lookups())
  assert.ok(problems.some((problem) => problem.includes("浏览器场景不存在 maduoduo.brand.title")))
  assert.deepEqual(findProblems(regression, lookups({ scenarioIds: new Set(["maduoduo.brand.title"]) })), [])
})

test("every maduoduo browser scenario needs an auto-browser case", () => {
  const regression = validRegression()
  const problems = findProblems(regression, lookups({ maduoduoScenarioIds: new Set(["maduoduo.brand.title"]) }))
  assert.ok(problems.some((problem) => problem.includes("maduoduo.brand.title 没有绑定到任何自动用例")))
})

test("a manual case needs a reason and a known frequency", () => {
  const regression = validRegression()
  regression.cases[0].execution = "manual"
  regression.cases[0].reason = ""
  regression.cases[0].frequency = "偶尔"
  const problems = findProblems(regression, lookups())
  assert.ok(problems.some((problem) => problem.includes("手工用例必须写 reason")))
  assert.ok(problems.some((problem) => problem.includes("frequency 必须是")))
})

test("duplicate ids and unknown enums are reported", () => {
  const regression = validRegression()
  regression.features.push({ ...regression.features[0] })
  regression.features[0].kind = "renamed"
  const problems = findProblems(regression, lookups())
  assert.ok(problems.some((problem) => problem.includes("功能编号重复：F001")))
  assert.ok(problems.some((problem) => problem.includes("kind 必须是")))
})

test("a windows path inside the root counts as inside", () => {
  const root = "C:\\repo"
  const full = win32.resolve(root, "packages\\maduoduo\\src\\shared\\brand.test.ts")
  assert.equal(isInsideRoot(root, full, win32), true)
})

test("a windows path outside the root is rejected", () => {
  const root = "C:\\repo"
  assert.equal(isInsideRoot(root, "C:\\repo\\..\\other\\file.ts", win32), false)
  assert.equal(isInsideRoot(root, "D:\\repo\\file.ts", win32), false)
})

test("the report lists every feature and case with its automation state", () => {
  const report = renderReport(validRegression())
  assert.ok(report.includes("功能 1 条，用例 1 条"))
  assert.ok(report.includes("| F001 | 示例功能 | 新增 | bcdb288b | 已迁移一致 | packages/maduoduo |"))
  assert.ok(report.includes("| T001 | F001 示例功能 | 示例用例 | 1. 打开应用 | 页面正常 | 自动·单元测试 | packages/maduoduo/src/shared/brand.test.ts |"))
})
