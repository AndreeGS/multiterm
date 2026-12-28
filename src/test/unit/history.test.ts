import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanHistory } from '../../domain/terminal/history.js';

const sep = (day: string) => `\x1b[2m── sessao anterior, restaurada em ${day}/12/2026, 09:00:00 ──`;

describe('historico restaurado', () => {
  it('tira a tela e os modos do programa que estava aberto', () => {
    assert.equal(cleanHistory('$ ls\r\na b\x1b[?1049h\x1b[Htela do claude\x1b[?1004h\x1b[?1003h'), '$ ls\r\na b');
    assert.equal(cleanHistory('$ ls\x1b[?1004h\x1b[?2004h'), '$ ls');
  });

  it('tira o ^[[O escrito na tela, sem mexer no resto do texto', () => {
    assert.equal(cleanHistory('^[[O$ echo ^[[A^[[I'), '$ echo ^[[A');
  });

  it('separadores antigos saem e os prompts vazios iguais viram um', () => {
    const raw = ['$ make', 'ok', sep('17'), '\x1b[0m^[[O\x1b[32m$', sep('18'), '\x1b[0m^[[O\x1b[32m$', sep('19'), '\x1b[32;22m$'].join('\r\n');
    const text = cleanHistory(raw);
    assert.equal(text.replace(/\x1b\[[\d;]*m/g, ''), '$ make\r\nok\r\n$');
    // A linha que ficou depende do que as removidas ligaram.
    assert.ok(text.endsWith('\x1b[2m\x1b[32;22m$'));
  });

  it('linhas iguais sem separador entre elas ficam', () => {
    assert.equal(cleanHistory('a\r\na'), 'a\r\na');
  });

  it('nada visivel = vazio', () => {
    assert.equal(cleanHistory(`\x1b[0m\r\n${sep('17')}\r\n\x1b[?1049htela`), '');
  });
});
