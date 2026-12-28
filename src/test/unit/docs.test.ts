import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { applyDocPatch, findMarkdownPaths, isMarkdownPath, parseDocs } from '../../domain/docs/doc.js';
import { isInside, listMarkdown, projectRoot, readDocImage, readMarkdown, resolveMarkdown } from '../../infrastructure/docs/markdown-files.js';

const paths = (line: string) => findMarkdownPaths(line).map((match) => match.path);

describe('caminhos de .md no terminal', () => {
  it('acha o caminho no meio do texto', () => {
    assert.deepEqual(paths('● Write(docs/spec.md)'), ['docs/spec.md']);
    assert.deepEqual(paths('criei `docs/spec-login.md` e ~/notas.md.'), ['docs/spec-login.md', '~/notas.md']);
    assert.deepEqual(paths('/abs/a.md:12:3 ../b.mdx ./c.markdown @README.md'), ['/abs/a.md', '../b.mdx', './c.markdown', 'README.md']);
    assert.deepEqual(paths('**docs/especificação.md**'), ['docs/especificação.md']);
  });

  it('a posicao aponta para o caminho, nao para o enfeite', () => {
    const line = 'ver (@docs/a.md)';
    const [match] = findMarkdownPaths(line);
    assert.equal(line.slice(match!.index, match!.index + match!.path.length), 'docs/a.md');
  });

  it('ignora URLs, outras extensoes e nomes que so parecem', () => {
    assert.deepEqual(paths('https://x.com/README.md a.mdb b.md5 c.md_old .md'), []);
  });
});

describe('documentos abertos', () => {
  it('descarta entradas invalidas', () => {
    const docs = parseDocs({ docs: [{ id: 'a', path: '/p/a.md', workspaceId: 'w' }, { id: 'b', path: '/etc/passwd' }, { path: '/x.md' }, null] });
    assert.deepEqual(docs, [{ id: 'a', path: '/p/a.md', rect: null, workspaceId: 'w' }]);
    assert.deepEqual(parseDocs('x'), []);
  });

  it('o patch nao troca o caminho', () => {
    const doc = parseDocs({ docs: [{ id: 'a', path: '/p/a.md', workspaceId: 'w' }] })[0]!;
    assert.equal(applyDocPatch(doc, { workspaceId: 'z', path: '/etc/x.md' } as never).path, '/p/a.md');
    assert.equal(applyDocPatch(doc, { workspaceId: 'z' }).workspaceId, 'z');
  });

  it('so markdown', () => {
    assert.ok(isMarkdownPath('/a/B.MD'));
    assert.ok(!isMarkdownPath('/a/b.txt'));
    assert.ok(!isMarkdownPath('/a\0/b.md'));
  });
});

describe('arquivos markdown', () => {
  const root = mkdtempSync(join(tmpdir(), 'multiterm-docs-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['.git', 'docs', 'src/deep', 'node_modules/x', '.claude', '.cache']) mkdirSync(join(root, dir), { recursive: true });
  for (const file of ['README.md', 'docs/spec.md', 'node_modules/x/README.md', '.claude/a.md', '.cache/b.md']) writeFileSync(join(root, file), '# oi');
  writeFileSync(join(root, 'docs/logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(root, 'docs/falsa.png'), 'segredo');

  it('caminho relativo vale a partir do cwd ou de uma pasta acima, ate a raiz do repositorio', () => {
    assert.equal(resolveMarkdown('docs/spec.md', root), join(root, 'docs/spec.md'));
    assert.equal(resolveMarkdown('docs/spec.md', join(root, 'src/deep')), join(root, 'docs/spec.md'));
    assert.equal(resolveMarkdown('nada.md', join(root, 'src/deep')), null);
    assert.equal(resolveMarkdown(join(root, 'README.md'), '/'), join(root, 'README.md'));
    assert.equal(resolveMarkdown('/etc/passwd', root), null);
  });

  it('raiz do projeto e o que esta dentro dela', () => {
    assert.equal(projectRoot(join(root, 'src/deep')), root);
    assert.ok(isInside(root, join(root, 'docs/spec.md')));
    assert.ok(isInside(root, join(root, '..nome.md')));
    assert.ok(!isInside(root, join(root, '../fora.md')));
  });

  it('lista sem dependencias nem pastas ocultas alheias', async () => {
    const files = await listMarkdown(root);
    assert.deepEqual(files.map((file) => file.relative).sort(), ['.claude/a.md', 'README.md', 'docs/spec.md']);
  });

  it('le o texto, ou diz por que nao', async () => {
    assert.deepEqual(await readMarkdown(join(root, 'README.md')), { text: '# oi' });
    assert.deepEqual(await readMarkdown(join(root, 'sumiu.md')), { error: 'O arquivo nao existe mais.' });
  });

  it('imagem do documento: so arquivo local que e mesmo imagem', async () => {
    const doc = join(root, 'docs/spec.md');
    assert.match((await readDocImage(doc, 'logo.png'))!, /^data:image\/png;base64,/);
    assert.equal(await readDocImage(doc, 'falsa.png'), null);
    assert.equal(await readDocImage(doc, 'https://x.com/a.png'), null);
  });
});
