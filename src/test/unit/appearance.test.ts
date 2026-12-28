import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { buildPalette, COLOR_PRESETS, contrast, mix, NO_COLORS, parseColors } from '../../domain/workspace/palette.js';
import { NO_PHOTO, parsePhoto, photoType } from '../../domain/workspace/photo.js';
import { parseSettings } from '../../domain/workspace/settings.js';
import { PhotoStore } from '../../infrastructure/persistence/photo-store.js';

describe('cores', () => {
  it('sem escolha, o tema fica puro', () => {
    const palette = buildPalette('paper', NO_COLORS);
    assert.equal(palette.base, 'paper');
    assert.equal(palette.custom, false);
    assert.deepEqual(palette.vars, {});
  });

  it('so o destaque nao mexe no fundo', () => {
    const { vars } = buildPalette('dark', { ...NO_COLORS, accent: '#ffcc00' });
    assert.equal(vars['--accent'], '#ffcc00');
    assert.equal(vars['--primary-fg'], '#101010');
    assert.equal(vars['--bg'], undefined);
  });

  it('painel claro sobre o tema escuro puxa o resto do tema claro', () => {
    const palette = buildPalette('dark', { ...NO_COLORS, panel: '#fafafa' });
    assert.equal(palette.base, 'paper');
    assert.ok(contrast(palette.colors.text, palette.colors.panel) > 4.5);
  });

  it('as combinacoes prontas sao legiveis', () => {
    for (const { name, colors } of COLOR_PRESETS) {
      const { vars } = buildPalette('dark', colors);
      assert.ok(contrast(colors.text, colors.panel) >= 7, name);
      assert.ok(contrast(vars['--fg-dim']!, colors.panel) >= 3, name);
      assert.ok(contrast(colors.accent, colors.panel) >= 4.5, name);
      assert.ok(contrast(vars['--primary-fg']!, vars['--primary-bg']!) >= 4.5, name);
    }
  });

  it('mistura e contraste', () => {
    assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
    assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  });

  it('so aceita #rrggbb', () => {
    assert.deepEqual(parseColors({ accent: '#ABCDEF', background: 'red', panel: '#fff', text: 'url(x)' }), { ...NO_COLORS, accent: '#abcdef' });
    assert.deepEqual(parseSettings({}).colors, NO_COLORS);
  });
});

describe('foto de fundo', () => {
  it('limita as opacidades e recusa nomes que nao sao do app', () => {
    assert.deepEqual(parsePhoto({ file: '../../x.png', opacity: 9, panelOpacity: 0, blur: -1 }), { file: null, opacity: 1, panelOpacity: 0.3, blur: 0 });
    assert.equal(parsePhoto({ file: '0123456789abcdef.jpg' }).file, '0123456789abcdef.jpg');
    assert.deepEqual(parseSettings({ photo: 'x' }).photo, NO_PHOTO);
  });

  it('reconhece a imagem pelo conteudo', () => {
    assert.equal(photoType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
    assert.equal(photoType(Buffer.from('RIFF0000WEBP')), 'webp');
    assert.equal(photoType(Buffer.from('<svg onload=x>')), null);
    assert.equal(photoType(Buffer.alloc(0)), null);
  });

  it('guarda uma copia, e apaga as que sairam de uso', () => {
    const dir = mkdtempSync(join(tmpdir(), 'multiterm-foto-'));
    after(() => rmSync(dir, { recursive: true, force: true }));
    const store = new PhotoStore(dir);
    writeFileSync(join(dir, 'a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]));
    writeFileSync(join(dir, 'b.jpg'), Buffer.from([0xff, 0xd8, 0xff, 2]));
    writeFileSync(join(dir, 'c.png'), 'texto');
    const first = store.import(join(dir, 'a.png'));
    const second = store.import(join(dir, 'b.jpg'));
    assert.equal(store.url(first.file), first.url);
    assert.throws(() => store.import(join(dir, 'c.png')), /nao e uma imagem/);
    store.prune(second.file);
    assert.deepEqual(readdirSync(join(dir, 'backgrounds')), [second.file]);
    assert.equal(store.url(first.file), null);
  });
});
