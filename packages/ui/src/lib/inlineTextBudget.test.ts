import { describe, expect, test } from 'bun:test';

import {
  cjkAwareCharLimit,
  INLINE_TEXT_DEFAULT_CHARS,
  resolveInlineTextBudgetChars,
  TEXT_TOTAL_MAX_CHARS,
} from './inlineTextBudget';

describe('inlineTextBudget', () => {
  test('derives the budget from the model context window', () => {
    expect(resolveInlineTextBudgetChars(32_000)).toBe(51_200)
    expect(resolveInlineTextBudgetChars(200_000)).toBe(240_000)
    expect(resolveInlineTextBudgetChars(1_000_000)).toBe(TEXT_TOTAL_MAX_CHARS)
    expect(resolveInlineTextBudgetChars(undefined)).toBeUndefined()
  })

  test('shrinks the budget by the session context already in use', () => {
    // 200k context, 150k used → headroom is 80% (160k) minus usage = 10k tokens.
    expect(resolveInlineTextBudgetChars(200_000, 150_000)).toBe(40_000)
    // History already beyond the headroom fraction leaves no inline budget;
    // extraction floors it to a short prefix plus the truncation note.
    expect(resolveInlineTextBudgetChars(200_000, 170_000)).toBe(0)
    // Unknown usage falls back to the plain context fraction.
    expect(resolveInlineTextBudgetChars(200_000, undefined)).toBe(240_000)
    expect(INLINE_TEXT_DEFAULT_CHARS).toBe(120_000)
  })

  test('tightens the char allowance for CJK-heavy content', () => {
    const latin = 'a'.repeat(30_000)
    const cjk = '这是一段很长的中文述职报告内容。'.repeat(2_000)
    expect(cjkAwareCharLimit(40_000, latin)).toBe(40_000)
    expect(cjkAwareCharLimit(40_000, cjk)).toBe(15_000)
  })
})
