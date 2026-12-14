import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';

import { DEFAULT_MADUODUO_BRAND_PROFILE } from './brand';

const repoFile = (relativePath: string): string => fileURLToPath(new URL(`../../../../${relativePath}`, import.meta.url));
const readJson = () => JSON.parse(fs.readFileSync(repoFile('brand/default.json'), 'utf8')) as {
  productName: string;
  appId: string;
  displayNames: Record<string, string>;
};

describe('brand defaults', () => {
  test('the shared default is brand/default.json', () => {
    const brand = readJson();
    expect(DEFAULT_MADUODUO_BRAND_PROFILE.productName).toBe(brand.productName);
    expect(DEFAULT_MADUODUO_BRAND_PROFILE.displayNames).toEqual(brand.displayNames);
  });

  test('the desktop fallback repeats the same profile', () => {
    const brand = readJson();
    const source = fs.readFileSync(repoFile('packages/electron/brand.mjs'), 'utf8');
    expect(source).toContain(`productName: '${brand.productName}'`);
    expect(source).toContain(`appId: '${brand.appId}'`);
    for (const [locale, name] of Object.entries(brand.displayNames)) {
      expect(source).toContain(`'${locale}': '${name}'`);
    }
  });

  test('the server fallback repeats the same profile', () => {
    const brand = readJson();
    const source = fs.readFileSync(repoFile('packages/web/server/lib/maduoduo/brand.ts'), 'utf8');
    expect(source).toContain(`productName: '${brand.productName}'`);
    for (const [locale, name] of Object.entries(brand.displayNames)) {
      expect(source).toContain(`'${locale}': '${name}'`);
    }
  });
});
