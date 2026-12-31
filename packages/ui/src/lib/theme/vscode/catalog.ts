import type { ThemeDefinition } from '../definition';

const FONT_STYLE_WORDS = /\b(?:(?:no|non|without)[\s-]*)?(?:italics?|bold)\b/gi;
const baseName = (name: string) => name.replace(FONT_STYLE_WORDS, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function withoutRepeatedPalettes<T extends { status: 'ready'; name: string; definition: ThemeDefinition } | { status: 'invalid' }>(variants: T[]): T[] {
  const palettes = new Set<string>();
  const names = new Set<string>();
  return variants.filter((variant) => {
    if (variant.status !== 'ready') return true;
    const appearance = variant.definition.metadata.variant;
    const palette = `${appearance}:${JSON.stringify(variant.definition.colors)}`;
    const name = `${appearance}:${baseName(variant.name)}`;
    if (palettes.has(palette) || names.has(name)) return false;
    palettes.add(palette);
    names.add(name);
    return true;
  });
}
