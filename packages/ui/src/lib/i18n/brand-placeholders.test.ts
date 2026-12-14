import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';

const messagesDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'messages');
const HARDCODED_BRAND = /Maduoduo|码多多|碼多多/;

// 品牌名只有一个来源（brand/<id>.json）。语言包里的展示文案必须写成 {brand}，
// 否则定制品牌构建会把码多多/Maduoduo 写死进界面。
describe('message brand placeholders', () => {
  test('no catalog ships a hardcoded product name', () => {
    const offenders: string[] = [];
    for (const file of fs.readdirSync(messagesDirectory)) {
      if (!file.endsWith('.ts') || file.includes('.test.')) continue;
      const lines = fs.readFileSync(path.join(messagesDirectory, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (HARDCODED_BRAND.test(line)) offenders.push(`${file}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
