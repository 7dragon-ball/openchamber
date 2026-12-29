import { describe, expect, test } from 'bun:test'

import {
  EXECUTION_FORK_DEFAULT_INSTRUCTIONS,
  EXECUTION_FORK_GOAL_INSTRUCTIONS,
  executionForkInstructionsForLocale,
} from './executionMeta'

describe('executionForkInstructionsForLocale', () => {
  test('uses Chinese handover instructions for Chinese locales', () => {
    for (const locale of ['zh-CN', 'zh-TW']) {
      const instructions = executionForkInstructionsForLocale(locale)
      expect(instructions.default).not.toBe(EXECUTION_FORK_DEFAULT_INSTRUCTIONS)
      expect(instructions.goal).not.toBe(EXECUTION_FORK_GOAL_INSTRUCTIONS)
      expect(instructions.default.startsWith('请根据')).toBe(true)
      expect(instructions.goal.startsWith('我分享的消息')).toBe(true)
    }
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
