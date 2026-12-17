import { isMaduoduoBuildProfileId } from './maduoduo-build-profile.mjs';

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

const assertHttpsFeedBase = (feedBase) => {
  let url;
  try {
    url = new URL(feedBase);
  } catch {
    throw new Error(`Invalid updater feed base "${feedBase}"; refusing to guess the feed`);
  }
  if (url.protocol !== 'https:'
    || url.username
    || url.password
    || url.search
    || url.hash) {
    throw new Error(`Invalid updater feed base "${feedBase}"; refusing to guess the feed`);
  }
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}/`;
};

export const maduoduoUpdaterFeed = (flavor, feedBase) => {
  if (!isMaduoduoBuildProfileId(flavor)) {
    throw new Error(`Unknown updater feed flavor "${String(flavor)}" (expected internal/customer/channel)`);
  }
  return { provider: 'generic', url: `${assertHttpsFeedBase(feedBase)}${flavor}/` };
};

export const resolveUpdaterFeed = ({
  environment = process.env,
  testBuild = false,
  profile,
} = {}) => {
  if (environment.OPENCHAMBER_E2E === '1' && testBuild === true) {
    const url = parseLoopbackUpdaterUrl(environment.OPENCHAMBER_UPDATER_E2E_URL);
    if (url) return { provider: 'generic', url };
  }
  const id = profile?.id;
  const feedBase = String(profile?.updateFeedBase ?? '').trim();
  if (!isMaduoduoBuildProfileId(id) || !feedBase) {
    throw new Error('The packaged profile carries no usable update feed base; refusing to guess the feed');
  }
  return maduoduoUpdaterFeed(id, feedBase);
};
