import http from 'node:http';

import type { Request } from '../shared/http-contracts.js';

const PERCENT_ESCAPE = /%[0-9a-fA-F]{2}/;

export const readSessionDirectoryHeaders = (req: Request) => {
  const header = req.get('x-opencode-directory');
  if (header) {
    const encoding = req.get('x-opencode-directory-encoding');
    let decoded = header;
    if (encoding === 'uri' || PERCENT_ESCAPE.test(header)) {
      try {
        decoded = decodeURIComponent(header);
      } catch {
        decoded = header;
      }
    }
    try {
      http.validateHeaderValue('x-opencode-directory', decoded);
      return { 'x-opencode-directory': decoded };
    } catch {
      return {
        'x-opencode-directory': encodeURIComponent(decoded),
        'x-opencode-directory-encoding': 'uri',
      };
    }
  }
  try {
    const directory = new URL(req.originalUrl, 'http://localhost').searchParams.get('directory') ?? undefined;
    return directory ? { 'x-opencode-directory': directory } : {};
  } catch {
    return {};
  }
};
