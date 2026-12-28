import { PANE_COLORS, parsePaneColor, type PaneColor } from './colors.js';
import {
  DEFAULT_LAYOUT,
  GRID_LAYOUTS,
  isLayout,
  parseCanvasView,
  parseTrackSizes,
  type CanvasView,
  type GridLayoutId,
  type LayoutId,
  type TrackSizes,
} from './layout.js';

export type LayoutSizes = Partial<Record<GridLayoutId, TrackSizes>>;

/**
 * Um conjunto nomeado de terminais, notas, tarefas, textos e grupos, com o
 * proprio layout e a propria vista da area livre. Trocar de workspace so
 * troca o que aparece: os terminais dos outros continuam rodando.
 */
export interface Workspace {
  readonly id: string;
  readonly name: string;
  /** Pinta o grupo de abas e o nome dele na barra lateral. */
  readonly color: PaneColor;
  readonly layout: LayoutId;
  /** Proporcoes ajustadas em cada grade. Ausente = tudo igual. */
  readonly layoutSizes: LayoutSizes;
  /** Pan e zoom da area livre. `null` = origem em 100%. */
  readonly canvasView: CanvasView | null;
}

/** O que a barra e a paleta precisam saber de cada workspace. */
export interface WorkspaceSummary {
  readonly id: string;
  readonly name: string;
  readonly color: PaneColor;
}

/** Workspace de quem ainda nao tinha nenhum: tudo que ja existia cai nele. */
export const DEFAULT_WORKSPACE_ID = 'default';
export const DEFAULT_WORKSPACE_NAME = 'Principal';
export const MAX_WORKSPACE_NAME = 40;
export const MAX_WORKSPACES = 20;

/** Cor de um workspace que ainda nao escolheu a sua: a primeira que nenhum outro usa. */
export function nextWorkspaceColor(used: readonly PaneColor[]): PaneColor {
  return AUTO_COLORS.find((color) => !used.includes(color)) ?? AUTO_COLORS[used.length % AUTO_COLORS.length]!;
}

/** Vermelho e ambar por ultimo: na barra eles tambem querem dizer erro e "aguardando voce". */
const AUTO_COLORS: readonly PaneColor[] = [
  'blue', 'purple', 'teal', 'green',
  ...PANE_COLORS.filter((color) => !['blue', 'purple', 'teal', 'green'].includes(color)),
];

export function createWorkspace(id: string, name: string, color: PaneColor = AUTO_COLORS[0]!): Workspace {
  return { id, name: cleanWorkspaceName(name) || 'Workspace', color, layout: DEFAULT_LAYOUT, layoutSizes: {}, canvasView: null };
}

export function cleanWorkspaceName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_WORKSPACE_NAME);
}

/**
 * Workspace de uma entidade vinda do disco. Arquivos de antes dos workspaces
 * nao tem o campo: tudo vai para o workspace padrao.
 */
export function parseWorkspaceId(raw: unknown): string {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= 64 ? raw : DEFAULT_WORKSPACE_ID;
}

/**
 * Ids dos itens cujo workspace nao existe mais (config resetado, workspace
 * apagado por fora). O renderer filtra por workspace: sem remapear, ficariam
 * invisiveis para sempre.
 */
export function orphanIds(
  items: Iterable<{ readonly id: string; readonly workspaceId: string }>,
  validIds: ReadonlySet<string>,
): string[] {
  const orphans: string[] = [];
  for (const item of items) {
    if (!validIds.has(item.workspaceId)) orphans.push(item.id);
  }
  return orphans;
}

export function parseLayoutSizes(raw: unknown): LayoutSizes {
  const sizes: LayoutSizes = {};
  if (typeof raw !== 'object' || raw === null) return sizes;
  for (const layout of GRID_LAYOUTS) {
    const parsed = parseTrackSizes(layout, (raw as Record<string, unknown>)[layout]);
    if (parsed) sizes[layout] = parsed;
  }
  return sizes;
}

/** `null` se faltar id; o resto cai no padrao. `used` = cores dos workspaces ja lidos. */
export function parseWorkspace(raw: unknown, used: readonly PaneColor[] = []): Workspace | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const input = raw as Record<string, unknown>;
  if (typeof input.id !== 'string' || !input.id || input.id.length > 64) return null;
  return {
    id: input.id,
    name: (typeof input.name === 'string' && cleanWorkspaceName(input.name)) || 'Workspace',
    color: parsePaneColor(input.color) ?? nextWorkspaceColor(used),
    layout: isLayout(input.layout) ? input.layout : DEFAULT_LAYOUT,
    layoutSizes: parseLayoutSizes(input.layoutSizes),
    canvasView: parseCanvasView(input.canvasView),
  };
}

export function summarize(workspace: Workspace): WorkspaceSummary {
  return { id: workspace.id, name: workspace.name, color: workspace.color };
}
