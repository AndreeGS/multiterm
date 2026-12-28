import type { ISearchDecorationOptions } from '@xterm/addon-search';
import type { ITheme } from '@xterm/xterm';
import { buildPalette, mix, type CustomColors } from '../domain/workspace/palette.js';
import type { PhotoSettings } from '../domain/workspace/photo.js';
import type { CursorStyle, Settings, ThemeId } from '../domain/workspace/settings.js';

/** O que um painel precisa saber para se pintar. */
export interface Appearance {
  readonly theme: ThemeId;
  readonly colors: CustomColors;
  readonly photo: PhotoSettings;
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly cursorStyle: CursorStyle;
  readonly cursorBlink: boolean;
  readonly scrollback: number;
}

/**
 * Cores do xterm por tema. O xterm pinta num canvas, entao nao enxerga as
 * variaveis CSS: cada tema repete aqui o fundo do painel e o texto.
 */
const TERMINAL_THEMES: Record<ThemeId, ITheme> = {
  dark: {
    background: '#151822',
    foreground: '#d5d9e4',
    cursor: '#6ea8fe',
    selectionBackground: '#2b4a8f',
  },
  // ANSI escurecido: o amarelo/branco padrao some sobre o papel.
  paper: {
    background: '#f5eddb',
    foreground: '#3a2e21',
    cursor: '#8a5526',
    cursorAccent: '#f5eddb',
    selectionBackground: '#dcc59a',
    black: '#3a2e21',
    red: '#a8382b',
    green: '#4d7524',
    yellow: '#8f6200',
    blue: '#2d5c88',
    magenta: '#843c73',
    cyan: '#24726b',
    white: '#8f8270',
    brightBlack: '#75654f',
    brightRed: '#c24a3a',
    brightGreen: '#5e8a30',
    brightYellow: '#a87a0c',
    brightBlue: '#3a6fa3',
    brightMagenta: '#9c4b8a',
    brightCyan: '#2e8a81',
    brightWhite: '#6b5d4a',
  },
};

/**
 * Num fundo claro, programas que pintam com cores proprias (truecolor) ainda
 * podem ficar ilegiveis; o xterm corrige o contraste do texto ate este minimo.
 */
const MIN_CONTRAST: Record<ThemeId, number> = {
  dark: 1,
  paper: 4.5,
};

/**
 * Destaque das ocorrencias da busca no terminal (o addon exige #RRGGBB). No
 * papel, o marrom escuro do tema escuro apagaria o texto: la vai amarelo claro.
 */
export const SEARCH_DECORATIONS: Record<ThemeId, ISearchDecorationOptions> = {
  dark: {
    matchBackground: '#6b5410',
    matchBorder: '#c9a227',
    matchOverviewRuler: '#c9a227',
    activeMatchBackground: '#c27c0e',
    activeMatchBorder: '#ffcf4d',
    activeMatchColorOverviewRuler: '#ffcf4d',
  },
  paper: {
    matchBackground: '#f0dc94',
    matchBorder: '#b0700f',
    matchOverviewRuler: '#b0700f',
    activeMatchBackground: '#e5b54f',
    activeMatchBorder: '#8a5526',
    activeMatchColorOverviewRuler: '#8a5526',
  },
};

/** Como o xterm se pinta. O mesmo objeto enquanto nada muda: trocar de tema redesenha o terminal inteiro. */
export interface TerminalLook {
  readonly theme: ITheme;
  readonly minContrast: number;
  readonly search: ISearchDecorationOptions;
  /** Com foto, o terminal nao pinta fundo: quem aparece e o painel translucido. */
  readonly transparent: boolean;
}

let look: { readonly key: string; readonly value: TerminalLook } | null = null;

export function terminalLook({ theme, colors: chosen, photo }: Appearance): TerminalLook {
  const transparent = photo.file !== null;
  const key = JSON.stringify([theme, chosen, transparent]);
  if (look?.key === key) return look.value;
  const { base, colors, custom } = buildPalette(theme, chosen);
  const value: TerminalLook = {
    theme: {
      ...TERMINAL_THEMES[base],
      ...(custom ? {
        foreground: colors.text,
        cursor: colors.accent,
        cursorAccent: colors.panel,
        selectionBackground: mix(colors.panel, colors.accent, 0.38),
      } : {}),
      background: transparent ? `${colors.panel}00` : colors.panel,
    },
    // Fundo escolhido a dedo, ou foto: as cores dos programas nao foram pensadas para eles.
    minContrast: custom || transparent ? 4.5 : MIN_CONTRAST[base],
    search: SEARCH_DECORATIONS[base],
    transparent,
  };
  look = { key, value };
  return value;
}

/** Variaveis postas por cima do tema na ultima vez: saem quando a cor volta ao padrao. */
let applied: string[] = [];

/** Tema, cores e escala da interface vivem no <html>; o CSS faz o resto. */
export function applyDocumentSettings(settings: Settings): void {
  const root = document.documentElement;
  const { base, vars } = buildPalette(settings.theme, settings.colors);
  root.dataset.theme = base;
  for (const name of applied) if (!(name in vars)) root.style.removeProperty(name);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  applied = Object.keys(vars);
  root.toggleAttribute('data-photo', settings.photo.file !== null);
  root.style.setProperty('--photo-opacity', String(settings.photo.opacity));
  root.style.setProperty('--photo-blur', `${settings.photo.blur}px`);
  root.style.setProperty('--panel-alpha', `${Math.round(settings.photo.panelOpacity * 100)}%`);
  root.style.setProperty('--ui-zoom', String(settings.uiScale));
}
