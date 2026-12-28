/**
 * Subagentes do Claude Code: os que o agente de um terminal abriu, e os que
 * esses abriram. Inicio e fim vem dos hooks (SubagentStart/SubagentStop); os
 * detalhes (tarefa, pai, tokens) sao lidos dos arquivos que o Claude grava ao
 * lado da conversa, e podem faltar.
 */
export interface Subagent {
  readonly id: string;
  /** `Explore`, `general-purpose`, ou o nome de um agente seu. */
  readonly type: string;
  /** Descricao curta da tarefa; `null` = ainda nao se sabe. */
  readonly description: string | null;
  /** Subagente que abriu este; `null` = o proprio agente do terminal. */
  readonly parentId: string | null;
  /** Inicio; retomado, e deslocado para `agora - startedAt` ser so o tempo rodando. */
  readonly startedAt: number;
  /** `null` = rodando. */
  readonly endedAt: number | null;
  /** Tokens que ja passaram pelo modelo; `null` = nada gravado ainda. */
  readonly tokens: number | null;
}

/** O que os arquivos do Claude dizem de um subagente. */
export interface SubagentDetails {
  readonly description: string | null;
  readonly parentId: string | null;
  readonly tokens: number | null;
  /** Terminou segundo o arquivo: cobre quem foi morto sem disparar o hook. */
  readonly finished: boolean;
}

/** Subagente em andamento listado no hook Stop do pai. */
export interface RunningSubagent {
  readonly id: string;
  readonly type: string;
  readonly description: string | null;
}

/** Guardados por terminal; passando disso, os terminados mais antigos saem. */
export const MAX_SUBAGENTS = 60;

/** O id vira nome de arquivo: so o formato que o Claude usa. */
export function parseSubagentId(raw: unknown): string | null {
  return typeof raw === 'string' && /^[\w-]{1,64}$/.test(raw) ? raw : null;
}

export function runningSubagents(list: readonly Subagent[]): number {
  return list.filter((agent) => agent.endedAt === null).length;
}

/** Entra na lista, ou volta a rodar (um subagente terminado pode ser retomado). */
export function withStarted(list: readonly Subagent[], started: RunningSubagent, now: number): readonly Subagent[] {
  const known = list.find((agent) => agent.id === started.id);
  if (known) {
    const next = {
      ...known,
      description: known.description ?? started.description,
      // Retomado: o tempo continua de onde parou, sem contar o intervalo.
      ...(known.endedAt === null ? {} : { startedAt: now - (known.endedAt - known.startedAt), endedAt: null }),
    };
    return list.map((agent) => (agent === known ? next : agent));
  }
  const next = [...list, { ...started, parentId: null, startedAt: now, endedAt: null, tokens: null }];
  while (next.length > MAX_SUBAGENTS) {
    const oldest = next.findIndex((agent) => agent.endedAt !== null);
    next.splice(Math.max(0, oldest), 1);
  }
  return next;
}

/** Marca como terminado; `id` nulo termina todos. Devolve a mesma lista se nada mudou. */
export function withEnded(list: readonly Subagent[], id: string | null, now: number): readonly Subagent[] {
  const ends = (agent: Subagent) => agent.endedAt === null && (id === null || agent.id === id);
  return list.some(ends) ? list.map((agent) => (ends(agent) ? { ...agent, endedAt: now } : agent)) : list;
}

/** Junta os detalhes lidos do disco. Devolve a mesma lista se nada mudou. */
export function withDetails(
  list: readonly Subagent[],
  details: ReadonlyMap<string, SubagentDetails>,
  now: number,
): readonly Subagent[] {
  let changed = false;
  const next = list.map((agent) => {
    const found = details.get(agent.id);
    if (!found) return agent;
    const merged: Subagent = {
      ...agent,
      description: found.description ?? agent.description,
      parentId: found.parentId ?? agent.parentId,
      tokens: found.tokens ?? agent.tokens,
      endedAt: agent.endedAt ?? (found.finished ? now : null),
    };
    const same = merged.description === agent.description && merged.parentId === agent.parentId &&
      merged.tokens === agent.tokens && merged.endedAt === agent.endedAt;
    if (same) return agent;
    changed = true;
    return merged;
  });
  return changed ? next : list;
}

export interface SubagentRow {
  readonly agent: Subagent;
  /** 0 = filho direto do agente do terminal. */
  readonly depth: number;
}

/**
 * Arvore em linhas, cada filho logo abaixo do pai. `active` tem os que rodam
 * e os pais deles (mesmo terminados, para o neto nao ficar solto);
 * `finished`, o resto. Pai desconhecido = filho direto.
 */
export function arrangeSubagents(list: readonly Subagent[]): { active: SubagentRow[]; finished: SubagentRow[] } {
  const byId = new Map(list.map((agent) => [agent.id, agent]));
  const active = new Set<string>();
  for (const agent of list) {
    if (agent.endedAt !== null) continue;
    let current: Subagent | undefined = agent;
    while (current && !active.has(current.id)) {
      active.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  return {
    active: treeRows(list.filter((agent) => active.has(agent.id))),
    finished: treeRows(list.filter((agent) => !active.has(agent.id))),
  };
}

function treeRows(list: readonly Subagent[]): SubagentRow[] {
  const ids = new Set(list.map((agent) => agent.id));
  const rows: SubagentRow[] = [];
  const seen = new Set<string>();
  const visit = (agent: Subagent, depth: number): void => {
    if (seen.has(agent.id)) return;
    seen.add(agent.id);
    rows.push({ agent, depth });
    for (const child of list) if (child.parentId === agent.id) visit(child, depth + 1);
  };
  for (const agent of list) if (!agent.parentId || !ids.has(agent.parentId)) visit(agent, 0);
  // Parentesco em circulo (arquivo adulterado): ninguem some por isso.
  for (const agent of list) visit(agent, 0);
  return rows;
}
