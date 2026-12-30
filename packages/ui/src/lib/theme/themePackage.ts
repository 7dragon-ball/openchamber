import { z } from 'zod';
import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { ThemeImportError } from './importErrors';


type PackageInput = Blob | { url: string };

export interface ThemePackageSource {
  package: PackageInput;
  digest: string;
  replace: { id: string; revision: string } | null;
}

const errorBody = z.object({
  error: z.enum(['invalid', 'conflict', 'locked', 'changed', 'size', 'source', 'download', 'save']),
  name: z.string().optional(),
});

export const isThemePackageSource = <Definition extends object>(value: Definition | ThemePackageSource): value is ThemePackageSource => 'package' in value;

const credentials = (): RequestCredentials => (isDesktopLocalOriginActive() ? 'omit' : 'include');

function postPackage(source: PackageInput, fields: Record<string, string>): Promise<Response> {
  if (source instanceof Blob) {
    return runtimeFetch(`/api/config/themes/package?${new URLSearchParams(fields).toString()}`, {
      method: 'POST',
      credentials: credentials(),
      headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
      body: source,
    });
  }
  return runtimeFetch('/api/config/themes/package/from-url', {
    method: 'POST',
    credentials: credentials(),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ url: source.url, ...fields }),
  });
}

export function sendThemePackage(request: ThemePackageSource): Promise<Response> {
  return postPackage(request.package, request.replace
    ? { digest: request.digest, replace: request.replace.id, revision: request.replace.revision }
    : { digest: request.digest });
}

export async function themePackageError(response: Response): Promise<ThemeImportError> {
  const body = errorBody.safeParse(await response.json().catch(() => null));
  if (!body.success) return new ThemeImportError('save');
  return new ThemeImportError(body.data.error, body.data.name ?? null);
}
