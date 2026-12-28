/**
 * Ordem das abas e abas divididas. A ordem vale para os paineis de todos os
 * workspaces numa lista so (cada workspace mostra os seus); uma divisao e um
 * par de paineis que aparecem lado a lado, vizinhos na barra.
 */
export type Split = readonly [left: string, right: string];

export interface PaneTabs {
  readonly order: readonly string[];
  readonly splits: readonly Split[];
}

const MAX_PANES = 1000;

export function emptyPaneTabs(): PaneTabs {
  return { order: [], splits: [] };
}

/** Valor vindo do disco ou do IPC: ids invalidos ou repetidos saem; cada painel fica em no maximo um par. */
export function parsePaneTabs(raw: unknown): PaneTabs {
  if (typeof raw !== 'object' || raw === null) return emptyPaneTabs();
  const input = raw as Record<string, unknown>;
  const order = Array.isArray(input.order) ? [...new Set(input.order.filter(isId))].slice(0, MAX_PANES) : [];
  const used = new Set<string>();
  const splits: Split[] = [];
  for (const pair of Array.isArray(input.splits) ? input.splits.slice(0, MAX_PANES) : []) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [left, right] = pair as unknown[];
    if (!isId(left) || !isId(right) || left === right || used.has(left) || used.has(right)) continue;
    used.add(left).add(right);
    splits.push([left, right]);
  }
  return { order, splits };
}

/** `ids` na ordem salva; os que ela nao conhece ficam no fim, na ordem em que vieram. */
export function sortBySaved(ids: readonly string[], saved: readonly string[]): string[] {
  const rank = new Map(saved.map((id, index) => [id, index]));
  const at = (id: string) => rank.get(id) ?? saved.length;
  return [...ids].sort((a, b) => at(a) - at(b));
}

export function splitOf(splits: readonly Split[], id: string): Split | null {
  return splits.find((pair) => pair.includes(id)) ?? null;
}

/** Leva a aba para antes de `beforeId` (`null` = fim). Um par anda junto e nao e aberto por quem chega. */
export function moveTab({ order, splits }: PaneTabs, id: string, beforeId: string | null): PaneTabs {
  const group: readonly string[] = splitOf(splits, id) ?? [id];
  // Soltar em cima de si mesma (ou do proprio par) nao muda nada.
  if (!order.includes(id) || (beforeId !== null && group.includes(beforeId))) return { order, splits };
  const rest = order.filter((other) => !group.includes(other));
  const anchor = beforeId === null ? null : splitOf(splits, beforeId)?.[0] ?? beforeId;
  const index = anchor === null ? -1 : rest.indexOf(anchor);
  const at = index < 0 ? rest.length : index;
  return { order: [...rest.slice(0, at), ...group, ...rest.slice(at)], splits };
}

/** Mostra `right` ao lado de `left`, desfazendo as divisoes em que estavam. */
export function splitTabs({ order, splits }: PaneTabs, left: string, right: string): PaneTabs {
  if (left === right || !order.includes(left) || !order.includes(right)) return { order, splits };
  const rest = order.filter((id) => id !== right);
  rest.splice(rest.indexOf(left) + 1, 0, right);
  return { order: rest, splits: [...unsplit(unsplit(splits, left), right), [left, right]] };
}

export function unsplit(splits: readonly Split[], id: string): readonly Split[] {
  return splits.filter((pair) => !pair.includes(id));
}

/** O que cada aba mostra: um painel, ou os dois de uma divisao (se os dois estao em `ids`). */
export function tabPages(ids: readonly string[], splits: readonly Split[]): string[][] {
  const present = new Set(ids);
  const done = new Set<string>();
  const pages: string[][] = [];
  for (const id of ids) {
    if (done.has(id)) continue;
    const pair = splitOf(splits, id);
    const page = pair && pair.every((other) => present.has(other)) ? [...pair] : [id];
    for (const other of page) done.add(other);
    pages.push(page);
  }
  return pages;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64;
}
