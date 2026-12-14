import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BRAND_ID = 'default';

const readBrandId = (env) => String(env.MADUODUO_BRAND || DEFAULT_BRAND_ID).trim() || DEFAULT_BRAND_ID;

const parseBrand = (file) => {
  const brand = JSON.parse(fs.readFileSync(file, 'utf8'));
  const productName = String(brand?.productName || '').trim();
  const appId = String(brand?.appId || '').trim();
  if (!productName || !appId) {
    throw new Error(`Invalid brand profile ${file}: productName and appId are required`);
  }
  return {
    id: String(brand.id || DEFAULT_BRAND_ID).trim() || DEFAULT_BRAND_ID,
    productName,
    appId,
    displayNames: brand.displayNames && typeof brand.displayNames === 'object' ? brand.displayNames : {},
    file,
  };
};

const FALLBACK_BRAND_PROFILE = {
  id: DEFAULT_BRAND_ID,
  productName: 'Maduoduo',
  appId: 'com.maduoduo.desktop',
  displayNames: {
    'zh-CN': '码多多',
    'zh-TW': '碼多多',
  },
  file: '',
};

// Packaged builds carry the profile next to the app resources; source checkouts
// keep it in <repo>/brand/<id>.json, which sits a few levels above the bundle
// output directory (dist-bundle) as well as next to this module. A build that
// ships neither (Nix, for example) keeps working on the same defaults.
const resolveBrandFile = (env) => {
  const packagedFile = process.resourcesPath ? path.join(process.resourcesPath, 'brand.json') : '';
  if (packagedFile && fs.existsSync(packagedFile)) return packagedFile;
  const fileName = `${readBrandId(env)}.json`;
  let directory = path.dirname(fileURLToPath(import.meta.url));
  while (true) {
    const candidate = path.join(directory, 'brand', fileName);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(directory);
    if (parent === directory) return '';
    directory = parent;
  }
};

const cache = new Map();

export const readBrandProfile = (env = process.env) => {
  const file = resolveBrandFile(env);
  if (!file) return FALLBACK_BRAND_PROFILE;
  if (!cache.has(file)) cache.set(file, parseBrand(file));
  return cache.get(file);
};

export const brandDisplayName = (locale) => {
  const brand = readBrandProfile();
  return brand.displayNames?.[locale] || brand.productName;
};

export const applyBrandName = (text, locale) => (
  text.replaceAll('{brand}', locale ? brandDisplayName(locale) : readBrandProfile().productName)
);
