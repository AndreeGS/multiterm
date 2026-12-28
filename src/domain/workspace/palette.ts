import type { ThemeId } from './settings.js';

/** Cores escolhidas por cima do tema; `null` = a do tema. Sempre `#rrggbb`. */
export interface CustomColors {
  readonly accent: string | null;
  /** Fundo da janela, atras dos paineis. */
  readonly background: string | null;
  /** Paineis e terminais. */
  readonly panel: string | null;
  readonly text: string | null;
}

export const NO_COLORS: CustomColors = { accent: null, background: null, panel: null, text: null };

type Colors = { readonly [K in keyof CustomColors]: string };

/** As quatro cores de cada tema, iguais as do `styles.css`. */
export const THEME_COLORS: Record<ThemeId, Colors> = {
  dark: { background: '#0f1116', panel: '#151822', text: '#d5d9e4', accent: '#6ea8fe' },
  paper: { background: '#e6d9bf', panel: '#f5eddb', text: '#3a2e21', accent: '#9a5b22' },
};

/** Combinacoes prontas, um clique em Configuracoes. */
export const COLOR_PRESETS: ReadonlyArray<{ readonly name: string; readonly colors: Colors }> = [
  { name: 'Oceano', colors: { background: '#08161f', panel: '#0f212c', text: '#d3e4ec', accent: '#45c0d6' } },
  { name: 'Floresta', colors: { background: '#0e1712', panel: '#16221b', text: '#d9e5dc', accent: '#6cc487' } },
  { name: 'Vinho', colors: { background: '#190d13', panel: '#25141c', text: '#eddde3', accent: '#ec7fa0' } },
  { name: 'Violeta', colors: { background: '#130f1e', panel: '#1c172b', text: '#e0dbef', accent: '#a78bfa' } },
  { name: 'Grafite', colors: { background: '#111111', panel: '#1b1b1b', text: '#dcdcdc', accent: '#f0a45d' } },
  { name: 'Nevoa', colors: { background: '#d9e0e8', panel: '#f5f7fa', text: '#25303c', accent: '#2b66b5' } },
];

export interface Palette {
  /** Tema que fornece o resto (verde/vermelho do diff, ANSI): o que combina com o fundo dos paineis. */
  readonly base: ThemeId;
  readonly colors: Colors;
  /** Alguma cor foi trocada? */
  readonly custom: boolean;
  /** Variaveis CSS a sobrepor; vazio = o tema puro. */
  readonly vars: Readonly<Record<string, string>>;
}

export function parseColor(raw: unknown): string | null {
  return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : null;
}

export function parseColors(raw: unknown): CustomColors {
  if (typeof raw !== 'object' || raw === null) return NO_COLORS;
  const input = raw as Record<string, unknown>;
  return {
    accent: parseColor(input.accent),
    background: parseColor(input.background),
    panel: parseColor(input.panel),
    text: parseColor(input.text),
  };
}

/**
 * Todas as cores da interface a partir das quatro escolhidas: bordas, texto
 * apagado, realces... saem da mistura delas, para combinar com qualquer fundo.
 */
export function buildPalette(theme: ThemeId, custom: CustomColors): Palette {
  // Painel claro sobre o tema escuro (ou o contrario): o resto vem do tema que combina.
  const base: ThemeId = custom.panel ? (isLight(custom.panel) ? 'paper' : 'dark') : theme;
  const defaults = THEME_COLORS[base];
  const colors: Colors = {
    accent: custom.accent ?? defaults.accent,
    background: custom.background ?? defaults.background,
    panel: custom.panel ?? defaults.panel,
    text: custom.text ?? defaults.text,
  };
  const { accent, background, panel, text } = colors;
  const vars: Record<string, string> = {};
  if (custom.background || custom.panel || custom.text) {
    Object.assign(vars, {
      '--bg': background,
      '--bg-panel': panel,
      '--bg-header': mix(panel, text, 0.045),
      '--fg': text,
      '--fg-dim': mix(text, panel, 0.42),
      '--border': mix(panel, text, 0.14),
      '--hover-bg': mix(panel, text, 0.1),
      '--hover-border': mix(panel, text, 0.22),
      '--input-bg': isLight(panel) ? mix(panel, '#ffffff', 0.5) : mix(panel, '#000000', 0.35),
      '--canvas-dot': mix(background, text, 0.14),
      '--scroll-thumb': mix(panel, text, 0.2),
      '--scroll-thumb-hover': mix(panel, text, 0.3),
      '--scroll-thumb-active': mix(panel, text, 0.4),
    });
  }
  if (custom.accent) {
    Object.assign(vars, {
      '--accent': accent,
      '--border-active': accent,
      '--primary-bg': accent,
      '--primary-border': accent,
      '--primary-hover': mix(accent, text, 0.15),
      '--primary-fg': contrast(accent, '#ffffff') >= contrast(accent, '#101010') ? '#ffffff' : '#101010',
      '--layout-fill': `${accent}2e`,
    });
  }
  return { base, colors, custom: Object.keys(vars).length > 0, vars };
}

/** `amount` de `b` sobre `a` (0 = so `a`). */
export function mix(a: string, b: string, amount: number): string {
  const [from, to] = [channels(a), channels(b)];
  return `#${from.map((value, i) => Math.round(value + (to[i]! - value) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/** Contraste WCAG entre duas cores (1 a 21). */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

export function isLight(color: string): boolean {
  return luminance(color) > 0.35;
}

function channels(color: string): number[] {
  return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
}

function luminance(color: string): number {
  const [r, g, b] = channels(color).map((value) => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
