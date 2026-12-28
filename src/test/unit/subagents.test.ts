import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  arrangeSubagents,
  MAX_SUBAGENTS,
  withDetails,
  withEnded,
  withStarted,
  type Subagent,
} from '../../domain/terminal/subagents.js';
import { ClaudeSubagentReader } from '../../infrastructure/usage/claude-subagent-reader.js';

const agent = (id: string, extra: Partial<Subagent> = {}): Subagent =>
  ({ id, type: 'Explore', description: null, parentId: null, startedAt: 0, endedAt: null, tokens: null, ...extra });
const shape = (rows: ReturnType<typeof arrangeSubagents>['active']) => rows.map((row) => `${row.depth}:${row.agent.id}`);

describe('subagentes: lista', () => {
  it('neto fica sob o pai, que aparece mesmo terminado enquanto o neto roda', () => {
    const { active, finished } = arrangeSubagents([
      agent('a', { endedAt: 5 }), agent('b'), agent('neto', { parentId: 'a' }), agent('c', { endedAt: 3 }),
    ]);
    assert.deepEqual(shape(active), ['0:a', '1:neto', '0:b']);
    assert.deepEqual(shape(finished), ['0:c']);
  });

  it('pai desconhecido ou em circulo nao some com ninguem', () => {
    assert.deepEqual(shape(arrangeSubagents([agent('a', { parentId: 'sumiu' })]).active), ['0:a']);
    const loop = arrangeSubagents([agent('a', { parentId: 'b' }), agent('b', { parentId: 'a' })]).active;
    assert.deepEqual(loop.map((row) => row.agent.id).sort(), ['a', 'b']);
  });

  it('retomado volta a rodar; o limite tira os terminados mais antigos', () => {
    const started = { id: 'a', type: 'Explore', description: null };
    const again = withStarted([agent('a', { endedAt: 5 })], started, 9);
    assert.deepEqual([again[0]!.startedAt, again[0]!.endedAt], [4, null]);
    let list: readonly Subagent[] = [agent('vivo'), agent('velho', { endedAt: 1 })];
    for (let i = 0; i < MAX_SUBAGENTS - 1; i += 1) list = withStarted(list, { ...started, id: `n${i}` }, i);
    assert.equal(list.length, MAX_SUBAGENTS);
    assert.ok(list.some((item) => item.id === 'vivo'));
    assert.ok(!list.some((item) => item.id === 'velho'));
  });

  it('sem mudanca devolve a mesma lista', () => {
    const list = [agent('a', { endedAt: 5, tokens: 3 })];
    assert.equal(withEnded(list, 'a', 9), list);
    assert.equal(withDetails(list, new Map([['a', { description: null, parentId: null, tokens: 3, finished: true }]]), 9), list);
  });
});

describe('ClaudeSubagentReader', () => {
  const SESSION = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
  let root: string;
  let dir: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'multiterm-subagents-'));
    dir = join(root, '-projeto', SESSION, 'subagents');
    mkdirSync(dir, { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const line = (id: string, tokens: number) => `${JSON.stringify({
    type: 'assistant', timestamp: '2026-12-28T10:00:00Z', requestId: 'r',
    message: { id, model: 'claude-haiku-5-5', usage: { input_tokens: tokens, output_tokens: 1 } },
  })}\n`;

  it('descricao, pai e tokens; so o que e novo e somado, sem repetir resposta', async () => {
    const file = join(dir, 'agent-a1.jsonl');
    writeFileSync(join(dir, 'agent-a1.meta.json'), JSON.stringify({ description: 'ler\nrotas', parentAgentId: 'p1', finished: true }));
    writeFileSync(file, line('m1', 10) + line('m1', 10));
    const reader = new ClaudeSubagentReader(root);
    assert.deepEqual((await reader.read(SESSION, ['a1'])).get('a1'),
      { description: 'ler rotas', parentId: 'p1', tokens: 11, finished: false });
    appendFileSync(file, line('m2', 20));
    // Parada ha tempo: agora o `finished` do arquivo vale.
    utimesSync(file, new Date(), new Date(Date.now() - 60_000));
    const next = (await reader.read(SESSION, ['a1'])).get('a1');
    assert.equal(next?.tokens, 32);
    assert.equal(next?.finished, true);
  });

  it('arquivo ausente, quebrado ou conversa desconhecida: segue sem detalhes', async () => {
    writeFileSync(join(dir, 'agent-a1.meta.json'), '{');
    const reader = new ClaudeSubagentReader(root);
    assert.equal((await reader.read(SESSION, ['a1', 'a2'])).size, 0);
    assert.equal((await reader.read('outra', ['a1'])).size, 0);
    assert.equal((await new ClaudeSubagentReader(join(root, 'nada')).read(SESSION, ['a1'])).size, 0);
  });
});
