import { describe, expect, test } from "bun:test"
import { deriveUsageStatsFromTokens, formatCompactTokens, formatDurationParts, formatSpeed } from "./composerStatsUtils"

describe("formatDurationParts（评审 R2 边界）", () => {
  test("<60s 保留一位小数", () => {
    expect(formatDurationParts(45200)).toEqual({ kind: "seconds", value: 45.2 })
    expect(formatDurationParts(0)).toBeNull()
  })

  test("59.95–60s 不显示 60.0秒，落入分格式", () => {
    expect(formatDurationParts(59950)).toEqual({ kind: "minutes", minutes: 1, seconds: 0 })
    expect(formatDurationParts(59999)).toEqual({ kind: "minutes", minutes: 1, seconds: 0 })
    expect(formatDurationParts(60000)).toEqual({ kind: "minutes", minutes: 1, seconds: 0 })
  })

  test("119.5–120s 进位到 2分0秒，而不是 1分0秒", () => {
    expect(formatDurationParts(119500)).toEqual({ kind: "minutes", minutes: 2, seconds: 0 })
    expect(formatDurationParts(119999)).toEqual({ kind: "minutes", minutes: 2, seconds: 0 })
  })

  test("正常分钟值不受影响", () => {
    expect(formatDurationParts(61400)).toEqual({ kind: "minutes", minutes: 1, seconds: 1 })
  })
})

describe("formatSpeed", () => {
  test("decodeMs<=0 返回 null（不冒充 0）", () => {
    expect(formatSpeed(100, 0)).toBeNull()
    expect(formatSpeed(100, -1)).toBeNull()
  })

  test("≥10 取整、<10 一位小数（取整在 formatSpeedText 渲染层）", () => {
    expect(formatSpeed(2080, 1_000_000)).toBe(2.08)
    expect(formatSpeed(2080, 1000)).toBe(2080)
    expect(formatSpeed(0, 1000)).toBe(0)
  })
})

describe("formatCompactTokens", () => {
  test("K/M 缩放：≥100 取整、<100 一位小数", () => {
    expect(formatCompactTokens(517)).toBe("517")
    expect(formatCompactTokens(9132)).toBe("9.1K")
    expect(formatCompactTokens(517_000)).toBe("517K")
    expect(formatCompactTokens(1_234_567)).toBe("1.2M")
  })
})

describe("deriveUsageStatsFromTokens", () => {
  test("uses session total cache read when older messages are not in the loaded window", () => {
    const usage = deriveUsageStatsFromTokens({ input: 17_954, output: 22, cache: { read: 384, write: 0 } })
    expect(usage?.cachePercent).toBe(2.1)
    expect(usage?.buckets).toEqual({ uncachedInput: 17_954, cacheRead: 384, cacheWrite: 0, output: 22 })
    expect(usage?.totalTokens).toBe(18_360)
  })
})

describe("deriveUsageStatsFromTokens cache write denominator", () => {
  test("includes cache.write in the denominator like computeCacheHitRate", () => {
    const usage = deriveUsageStatsFromTokens({ input: 100, output: 0, cache: { read: 50, write: 50 } })
    expect(usage?.cachePercent).toBe(25)
    expect(usage?.buckets).toEqual({ uncachedInput: 100, cacheRead: 50, cacheWrite: 50, output: 0 })
  })
})
