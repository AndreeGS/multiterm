import type { SubagentDetails } from '../../domain/terminal/subagents.js';
import type { TerminalService } from './terminal-service.js';

const REFRESH_MS = 2000;
/** Depois de terminar, o fim da transcricao ainda pode estar indo para o disco. */
const SETTLE_MS = 6000;

/** Porta: detalhes dos subagentes `ids` de uma conversa. */
export interface SubagentReader {
  read(sessionId: string, ids: readonly string[]): Promise<ReadonlyMap<string, SubagentDetails>>;
  retain(ids: ReadonlySet<string>): void;
}

/**
 * Caso de uso: completar os subagentes que os hooks anunciam com o que o
 * Claude grava em disco. So le enquanto ha algum rodando (ou recem-terminado).
 */
export class SubagentService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly terminals: Pick<TerminalService, 'list' | 'setSubagentDetails'>,
    private readonly reader: SubagentReader,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async refresh(now = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const terminals = this.terminals.list();
      this.reader.retain(new Set(terminals.flatMap((terminal) => terminal.subagents.map((agent) => agent.id))));
      for (const { id, claudeSession, subagents } of terminals) {
        const ids = subagents
          .filter((agent) => agent.endedAt === null || now - agent.endedAt < SETTLE_MS)
          .map((agent) => agent.id);
        if (!claudeSession || ids.length === 0) continue;
        this.terminals.setSubagentDetails(id, await this.reader.read(claudeSession, ids));
      }
    } catch (error) {
      console.error('[subagentes] falha ao ler detalhes:', error);
    } finally {
      this.running = false;
    }
  }
}
