import { DEFAULT_MADUODUO_BUILD_PROFILE_ID, isMaduoduoBuildProfileId } from './maduoduo-build-profile.mjs';

export const MADUODUO_UPDATER_FEED_BASE = 'https://tgdataxai-pkg.oss-cn-beijing.aliyuncs.com/maduoduo/desktop/stable/';

export const maduoduoUpdaterFeed = (flavor) => {
  if (!isMaduoduoBuildProfileId(flavor)) {
    throw new Error(`Unknown updater feed flavor "${String(flavor)}" (expected internal/customer/channel)`);
  }
  return { provider: 'generic', url: `${MADUODUO_UPDATER_FEED_BASE}${flavor}/` };
};

export const isUpdateChannel = (value) => value === 'stable' || value === 'canary';

export const isCanaryVersion = (version) => /-canary\./.test(String(version ?? ''));

export const normalizeUpdateChannel = (value, appVersion) => {
  if (isUpdateChannel(value)) return value;
  return isCanaryVersion(appVersion) ? 'canary' : 'stable';
};

const isLoopbackHostname = (hostname) => {
  if (hostname === '::1' || hostname === '[::1]') return true;
  const octets = hostname.split('.');
  if (octets.length !== 4 || octets.some((octet) => !/^\d{1,3}$/.test(octet))) return false;
  const values = octets.map(Number);
  return values[0] === 127 && values.every((value) => value <= 255);
};

export const parseLoopbackUpdaterUrl = (value) => {
  if (!value) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:')
      || !isLoopbackHostname(url.hostname)
      || url.username
      || url.password
      || url.search
      || url.hash) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
};

export const resolveUpdaterFeed = ({
  environment = process.env,
  testBuild = false,
  flavor = DEFAULT_MADUODUO_BUILD_PROFILE_ID,
} = {}) => {
  const productionFeed = maduoduoUpdaterFeed(flavor);
  if (environment.OPENCHAMBER_E2E !== '1'
    || testBuild !== true) {
    return productionFeed;
  }

  const url = parseLoopbackUpdaterUrl(environment.OPENCHAMBER_UPDATER_E2E_URL);
  if (!url) return productionFeed;
  return { provider: 'generic', url };
};
