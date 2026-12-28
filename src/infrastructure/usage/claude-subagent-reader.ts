import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SubagentDetails } from '../../domain/terminal/subagents.js';
import { parseSubagentId } from '../../domain/terminal/subagents.js';
import { parseUsageLine } from '../../domain/usage/transcript.js';
import { totalTokens } from '../../domain/usage/types.js';
import { claudeProjectsDir } from './claude-paths.js';
import { readNewLines, type FileCursor } from './jsonl-tail.js';

const USAGE_MARK = Buffer.from('"usage"');
const MAX_DESCRIPTION = 200;
/** `finished` so vale com a transcricao parada: um subagente retomado volta a escrever. */
const QUIET_MS = 10_000;

interface TokenCount {
  readonly cursor: FileCursor;
  readonly seen: Set<string>;
  tokens: number;
}

/**
 * Detalhes dos subagentes de uma conversa, em
 * `<projetos>/<projeto>/<conversa>/subagents/agent-<id>.{meta.json,jsonl}`.
 *
 * E um formato interno do Claude Code, sem garantia: o que faltar ou mudar
 * vira `null`, e a arvore continua so com o que os hooks informam.
 */
export class ClaudeSubagentReader {
  private readonly dirs = new Map<string, string>();
  private readonly counts = new Map<string, TokenCount>();

  constructor(private readonly projectsDir = claudeProjectsDir()) {}

  async read(sessionId: string, ids: readonly string[]): Promise<Map<string, SubagentDetails>> {
    const found = new Map<string, SubagentDetails>();
    const dir = await this.dirOf(sessionId);
    if (!dir) return found;
    await Promise.all(ids.map(async (id) => {
      const [meta, transcript] = await Promise.all([
        readMeta(join(dir, `agent-${id}.meta.json`)),
        this.readTokens(join(dir, `agent-${id}.jsonl`)),
      ]);
      if (!meta && !transcript) return;
      found.set(id, {
        description: meta?.description ?? null,
        parentId: meta?.parentId ?? null,
        tokens: transcript?.tokens || null,
        finished: Boolean(meta?.finished && transcript && Date.now() - transcript.mtimeMs > QUIET_MS),
      });
    }));
    return found;
  }

  /** Esquece os contadores de quem nao interessa mais. */
  retain(ids: ReadonlySet<string>): void {
    for (const file of this.counts.keys()) {
      const id = /agent-([\w-]+)\.jsonl$/.exec(file)?.[1];
      if (!id || !ids.has(id)) this.counts.delete(file);
    }
  }

  /** A pasta do projeto e uma codificacao do caminho: procura pelo id da conversa. */
  private async dirOf(sessionId: string): Promise<string | null> {
    const known = this.dirs.get(sessionId);
    if (known) return known;
    let projects: string[];
    try {
      projects = await readdir(this.projectsDir);
    } catch {
      return null;
    }
    for (const project of projects) {
      const dir = join(this.projectsDir, project, sessionId, 'subagents');
      try {
        if (!(await stat(dir)).isDirectory()) continue;
      } catch {
        continue;
      }
      this.dirs.set(sessionId, dir);
      return dir;
    }
    return null;
  }

  private async readTokens(file: string): Promise<{ tokens: number; mtimeMs: number } | null> {
    try {
      const info = await stat(file);
      let count = this.counts.get(file);
      if (!count || info.size < count.cursor.offset) {
        count = { cursor: { offset: 0 }, seen: new Set(), tokens: 0 };
        this.counts.set(file, count);
      }
      const current = count;
      if (info.size > current.cursor.offset) {
        await readNewLines(file, current.cursor, info.size, USAGE_MARK, (line) => {
          const record = parseUsageLine(line);
          // Uma resposta ocupa varias linhas (uma por bloco), com o mesmo consumo.
          if (!record || (record.key !== null && current.seen.has(record.key))) return;
          if (record.key !== null) current.seen.add(record.key);
          current.tokens += totalTokens(record.totals);
        });
      }
      return { tokens: current.tokens, mtimeMs: info.mtimeMs };
    } catch {
      return null; // ainda nao foi criado, ou sumiu
    }
  }
}

async function readMeta(file: string): Promise<{ description: string | null; parentId: string | null; finished: boolean } | null> {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as unknown;
    if (typeof raw !== 'object' || raw === null) return null;
    const meta = raw as Record<string, unknown>;
    const description = typeof meta.description === 'string'
      ? meta.description.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, MAX_DESCRIPTION)
      : '';
    return {
      description: description || null,
      parentId: parseSubagentId(meta.parentAgentId),
      finished: meta.finished === true,
    };
  } catch {
    return null;
  }
}
