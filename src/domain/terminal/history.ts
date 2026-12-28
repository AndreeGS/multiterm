/** Entrada na tela alternativa: dai em diante o historico salvo e a tela de um programa, nao do shell. */
const ALT_SCREEN = '\x1b[?1049h';
/** Liga/desliga modo do terminal (foco, mouse, colagem...). */
const PRIVATE_MODE = /\x1b\[\?[\d;]+[hl]/g;
/** Aviso de foco que um shell sem suporte a ele escreveu na tela, como texto. */
const FOCUS_ECHO = /\^\[\[[IO]/g;
const CSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const COLOR = /\x1b\[[\d;]*m/g;
const SEPARATOR = /^── sessao anterior, restaurada em .* ──$/;

/** Linha entre o historico restaurado e o shell novo. */
export function historySeparator(when: string): string {
  return `\x1b[0m\r\n\x1b[2m── sessao anterior, restaurada em ${when} ──\x1b[0m\r\n`;
}

/**
 * Historico salvo pronto para escrever num terminal novo. O programa que o
 * deixou aberto (o Claude, um vim) ja nao existe: os modos que ele ligou
 * fariam o xterm mandar foco e mouse para o shell novo, que os escreveria na
 * tela (`^[[O`). Separadores de restauracoes antigas saem, e os prompts vazios
 * iguais entre eles viram um so. Vazio = nada a mostrar.
 */
export function cleanHistory(raw: string): string {
  const alt = raw.indexOf(ALT_SCREEN);
  const text = (alt >= 0 ? raw.slice(0, alt) : raw).replace(PRIVATE_MODE, '').replace(FOCUS_ECHO, '');

  const lines: string[] = [];
  // Cores de uma linha removida: as seguintes so dizem o que muda em relacao a elas.
  let colors = '';
  let afterSeparator = false;
  for (const line of text.split('\r\n')) {
    const plain = visible(line);
    if (SEPARATOR.test(plain)) {
      colors += (line.match(COLOR) ?? []).join('');
      afterSeparator = true;
      continue;
    }
    const last = lines[lines.length - 1];
    if (afterSeparator && last !== undefined && plain === visible(last)) {
      colors = (last.match(COLOR) ?? []).join('') + colors;
      lines.pop();
    }
    afterSeparator = false;
    lines.push(colors + line);
    colors = '';
  }
  const result = lines.join('\r\n') + colors;
  return visible(result) ? result : '';
}

function visible(line: string): string {
  return line.replace(CSI, '').trim();
}
