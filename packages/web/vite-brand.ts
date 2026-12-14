import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeMaduoduoBrandProfile, type MaduoduoBrandProfile } from '../maduoduo/src/shared/brand';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// brand/<id>.json 是品牌唯一来源：打包标识、原生外壳与 Web 首屏都从同一份 profile 派生。
// MADUODUO_BRAND 选择其它 profile 时可定制品牌，缺省回落到品牌默认值。
export const readBrandProfileForBuild = (): MaduoduoBrandProfile => {
  const id = (process.env.MADUODUO_BRAND || '').trim() || 'default';
  const file = path.resolve(__dirname, '../../brand', `${id}.json`);
  try {
    return normalizeMaduoduoBrandProfile(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return normalizeMaduoduoBrandProfile(undefined);
  }
};

export const brandProfileDefine = (profile: MaduoduoBrandProfile = readBrandProfileForBuild()): string => (
  JSON.stringify(JSON.stringify({ productName: profile.productName, displayNames: profile.displayNames }))
);

export const brandHtmlPlugin = (profile: MaduoduoBrandProfile = readBrandProfileForBuild()) => ({
  name: 'maduoduo-brand-html',
  transformIndexHtml(html: string) {
    return html
      .replaceAll('%MADUODUO_BRAND_NAME%', profile.productName)
      .replaceAll('%MADUODUO_BRAND_APP_TITLE%', `${profile.productName} - AI Coding Assistant`);
  },
});
