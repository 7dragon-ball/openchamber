import { describe, expect, test } from 'bun:test'

import {
  EXECUTION_FORK_DEFAULT_INSTRUCTIONS,
  EXECUTION_FORK_GOAL_INSTRUCTIONS,
  executionForkInstructionsForLocale,
} from './executionMeta'

describe('executionForkInstructionsForLocale', () => {
  test('uses Simplified Chinese handover instructions for zh-CN', () => {
    const instructions = executionForkInstructionsForLocale('zh-CN')
    expect(instructions.default.startsWith('请根据')).toBe(true)
    expect(instructions.goal.startsWith('我分享的消息')).toBe(true)
  })

  test('uses Traditional Chinese handover instructions for zh-TW', () => {
    const instructions = executionForkInstructionsForLocale('zh-TW')
    expect(instructions.default.startsWith('請根據')).toBe(true)
    expect(instructions.goal.startsWith('我分享的訊息')).toBe(true)
  })

  test('keeps the English prompt for other locales', () => {
    expect(executionForkInstructionsForLocale('en')).toEqual({
      default: EXECUTION_FORK_DEFAULT_INSTRUCTIONS,
      goal: EXECUTION_FORK_GOAL_INSTRUCTIONS,
    })
    expect(executionForkInstructionsForLocale('ja')).toEqual({
      default: EXECUTION_FORK_DEFAULT_INSTRUCTIONS,
      goal: EXECUTION_FORK_GOAL_INSTRUCTIONS,
    })
  })
})
