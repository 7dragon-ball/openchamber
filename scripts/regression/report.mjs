import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import process from "node:process"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, "../..")
const DATA_FILE = join(REPO_ROOT, "docs/regression/regression.json")
const REPORT_FILE = join(REPO_ROOT, "docs/regression/功能与用例总表.md")

const FEATURE_KIND_LABELS = { added: "新增", changed: "修改上游", removed: "删除上游入口" }

const FEATURE_STATUS_LABELS = {
  migrated: "已迁移一致",
  differs: "已迁移有差异",
  missing: "未迁移",
  pending: "待确认",
  rejected: "不做",
}

const EXECUTION_LABELS = {
  "auto-unit": "自动·单元测试",
  "auto-browser": "自动·浏览器",
  manual: "手工",
  pending: "待迁移",
}

const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ")

const row = (values) => `| ${values.map(cell).join(" | ")} |`

const countText = (keys, labels) => {
  const counts = new Map()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return [...counts.entries()].map(([key, count]) => `${labels[key] ?? key} ${count}`).join("，")
}

const locationOrReason = (entry) => {
  if (entry.execution === "manual") return `${entry.reason}，${entry.frequency}`
  if (entry.execution === "pending") return entry.reason
  return entry.location
}

export const renderReport = (regression) => {
  const features = Array.isArray(regression.features) ? regression.features : []
  const cases = Array.isArray(regression.cases) ? regression.cases : []
  const featureName = new Map(features.map((feature) => [feature.id, feature.name]))
  const lines = [
    "<!-- 本文件由 bun run regression:report 从 regression.json 生成，不要手改 -->",
    "",
    "# 功能与用例总表",
    "",
    `功能 ${features.length} 条，用例 ${cases.length} 条。`,
    "",
  ]
  if (features.length) {
    lines.push(`功能状态：${countText(features.map((feature) => feature.status), FEATURE_STATUS_LABELS)}。`)
    lines.push("")
  }
  if (cases.length) {
    lines.push(`用例执行方式：${countText(cases.map((entry) => entry.execution), EXECUTION_LABELS)}。`)
    lines.push("")
  }
  lines.push("## 功能清单", "")
  lines.push(row(["编号", "功能", "类型", "1.0 来源 commit", "2.0 状态", "2.0 证据"]))
  lines.push("|---|---|---|---|---|---|")
  for (const feature of features) {
    lines.push(row([
      feature.id,
      feature.name,
      FEATURE_KIND_LABELS[feature.kind] ?? feature.kind,
      (feature.commits ?? []).join(" "),
      FEATURE_STATUS_LABELS[feature.status] ?? feature.status,
      feature.evidence || "—",
    ]))
  }
  lines.push("")
  lines.push("## 用例清单", "")
  lines.push(row(["编号", "功能", "用例", "步骤", "预期", "执行方式", "位置或原因"]))
  lines.push("|---|---|---|---|---|---|---|")
  for (const entry of cases) {
    lines.push(row([
      entry.id,
      `${entry.feature} ${featureName.get(entry.feature) ?? ""}`,
      entry.title,
      (entry.steps ?? []).map((step, index) => `${index + 1}. ${step}`).join("；"),
      entry.expected,
      EXECUTION_LABELS[entry.execution] ?? entry.execution,
      locationOrReason(entry),
    ]))
  }
  lines.push("")
  return `${lines.join("\n")}\n`
}

const main = () => {
  const regression = JSON.parse(readFileSync(DATA_FILE, "utf8"))
  writeFileSync(REPORT_FILE, renderReport(regression))
  console.log("已生成 docs/regression/功能与用例总表.md")
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
