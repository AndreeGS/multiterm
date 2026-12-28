import { lexer, type Token, type Tokens } from 'marked';

export interface MarkdownHooks {
  /** Clicou num link do documento (o endereco como esta escrito). */
  onLink(href: string): void;
  /** Endereco utilizavel de uma imagem; `null` = nao da para mostrar. */
  loadImage(src: string): Promise<string | null>;
}

/**
 * Markdown -> elementos da pagina, no a no e sempre por `textContent`: nada do
 * arquivo vira HTML, entao um `.md` de fora nao injeta marcacao nem estilo na
 * janela. Do HTML embutido sobra so o texto.
 */
export function renderMarkdown(source: string, hooks: MarkdownHooks): DocumentFragment {
  const root = document.createDocumentFragment();
  const { header, body } = splitFrontMatter(source);
  if (header) {
    const box = node('pre', 'doc-front-matter');
    box.textContent = header;
    root.append(box);
  }
  root.append(...blocks(lexer(body), hooks));
  numberAnchors(root);
  return root;
}

/** Cabecalho YAML entre `---` no comeco do arquivo. */
function splitFrontMatter(source: string): { header: string; body: string } {
  const found = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  return found ? { header: found[1]!, body: source.slice(found[0].length) } : { header: '', body: source };
}

function blocks(tokens: readonly Token[], hooks: MarkdownHooks): Node[] {
  return tokens.flatMap((token) => block(token, hooks));
}

function block(token: Token, hooks: MarkdownHooks): Node[] {
  switch (token.type) {
    case 'space':
    case 'def':
      return [];
    case 'hr':
      return [node('hr')];
    case 'heading': {
      const heading = token as Tokens.Heading;
      return [wrap(node(`h${Math.min(6, heading.depth)}` as 'h1'), inline(heading.tokens, hooks))];
    }
    case 'paragraph':
      return [wrap(node('p'), inline((token as Tokens.Paragraph).tokens, hooks))];
    case 'blockquote':
      return [wrap(node('blockquote'), blocks((token as Tokens.Blockquote).tokens, hooks))];
    case 'code': {
      const code = token as Tokens.Code;
      const pre = node('pre');
      const lang = code.lang?.trim().split(/\s+/)[0];
      if (lang) pre.dataset.lang = lang;
      const body = node('code');
      body.textContent = code.text;
      pre.append(body);
      return [pre];
    }
    case 'list': {
      const list = token as Tokens.List;
      const element = node(list.ordered ? 'ol' : 'ul');
      if (list.ordered && typeof list.start === 'number' && list.start !== 1) element.setAttribute('start', String(list.start));
      for (const item of list.items) {
        const li = node('li', item.task ? 'doc-task' : '');
        // O marcador ja veio como token em versoes novas do marked; senao, sai do proprio item.
        if (item.task && !hasCheckbox(item.tokens)) li.append(checkbox(item.checked === true));
        li.append(...blocks(item.tokens, hooks));
        element.append(li);
      }
      return [element];
    }
    case 'table': {
      const table = token as Tokens.Table;
      const head = node('thead');
      head.append(row('th', table.header, table.align, hooks));
      const body = node('tbody');
      body.append(...table.rows.map((cells) => row('td', cells, table.align, hooks)));
      const box = node('div', 'doc-table');
      box.append(wrap(node('table'), [head, body]));
      return [box];
    }
    case 'html': {
      const text = plainText((token as Tokens.HTML).text).trim();
      return text ? [wrap(node('p'), [document.createTextNode(text)])] : [];
    }
    default:
      // Item de lista compacto traz o texto direto; o resto e conteudo de linha.
      return inline([token], hooks);
  }
}

function inline(tokens: readonly Token[] | undefined, hooks: MarkdownHooks): Node[] {
  return (tokens ?? []).flatMap((token): Node[] => {
    switch (token.type) {
      case 'strong':
      case 'em':
      case 'del':
        return [wrap(node(token.type), inline((token as Tokens.Strong).tokens, hooks))];
      case 'codespan': {
        const code = node('code');
        code.textContent = (token as Tokens.Codespan).text;
        return [code];
      }
      case 'br':
        return [node('br')];
      case 'checkbox':
        return [checkbox((token as Tokens.Checkbox).checked)];
      case 'link': {
        const { href, title, tokens: content } = token as Tokens.Link;
        const link = node('a');
        // Sem `href` navegavel: quem decide o que abrir e o app.
        link.setAttribute('role', 'link');
        link.tabIndex = 0;
        link.title = title ? `${title}\n${href}` : href;
        link.append(...inline(content, hooks));
        const open = (event: Event) => {
          event.preventDefault();
          event.stopPropagation();
          hooks.onLink(href);
        };
        link.addEventListener('click', open);
        link.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') open(event);
        });
        return [link];
      }
      case 'image': {
        const { href, text } = token as Tokens.Image;
        const slot = node('span', 'doc-image');
        slot.textContent = `🖼 ${text || href}`;
        slot.title = href;
        void hooks.loadImage(href).then((url) => {
          if (!url) return;
          const image = node('img');
          image.alt = text;
          image.src = url;
          slot.replaceChildren(image);
        });
        return [slot];
      }
      case 'html': {
        const raw = (token as Tokens.HTML).text;
        return /^<br\s*\/?>$/i.test(raw.trim()) ? [node('br')] : [document.createTextNode(plainText(raw))];
      }
      default: {
        const { tokens: nested } = token as Tokens.Generic;
        if (nested?.length) return inline(nested, hooks);
        return [document.createTextNode(decodeEntities((token as Tokens.Text).text ?? token.raw))];
      }
    }
  });
}

function row(tag: 'th' | 'td', cells: readonly Tokens.TableCell[], align: Tokens.Table['align'], hooks: MarkdownHooks): HTMLElement {
  return wrap(node('tr'), cells.map((cell, index) => {
    const element = wrap(node(tag), inline(cell.tokens, hooks));
    const side = align[index];
    if (side) element.style.textAlign = side;
    return element;
  }));
}

function hasCheckbox(tokens: readonly Token[]): boolean {
  return tokens.some((token) => token.type === 'checkbox'
    || ((token.type === 'text' || token.type === 'paragraph') && hasCheckbox((token as Tokens.Generic).tokens ?? [])));
}

function checkbox(checked: boolean): HTMLElement {
  const box = node('span', checked ? 'doc-check done' : 'doc-check');
  box.textContent = checked ? '☑' : '☐';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', checked ? 'feito' : 'a fazer');
  return box;
}

/** Ancoras como as do GitHub (`#criterios-de-aceite`), para os links do sumario. */
function numberAnchors(root: DocumentFragment): void {
  const used = new Map<string, number>();
  for (const heading of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    const slug = (heading.textContent ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    const count = used.get(slug) ?? 0;
    used.set(slug, count + 1);
    heading.dataset.anchor = count ? `${slug}-${count}` : slug;
  }
}

/** Texto de um trecho de HTML. O DOMParser cria um documento inerte: nada carrega nem executa. */
function plainText(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
}

function decodeEntities(text: string): string {
  // So a propria entidade passa pelo parser: um `<` solto no texto continua texto.
  return text.replace(/&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/gi, (entity) => plainText(entity) || entity);
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

function wrap<T extends HTMLElement>(element: T, children: readonly Node[]): T {
  element.append(...children);
  return element;
}
