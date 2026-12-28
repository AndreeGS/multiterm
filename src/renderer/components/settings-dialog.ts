import { buildPalette, COLOR_PRESETS, contrast, NO_COLORS, type CustomColors } from '../../domain/workspace/palette.js';
import { PANEL_OPACITY, PHOTO_BLUR, PHOTO_OPACITY, type PhotoSettings } from '../../domain/workspace/photo.js';
import { trapFocus } from './modal.js';

import {
  CURSOR_STYLES,
  DEFAULT_EDITOR,
  DEFAULT_FONT_FAMILY,
  SCROLLBACK_MAX,
  SCROLLBACK_MIN,
  cleanFontFamily,
  type CursorStyle,
  defaultSettings,
  editorArgv,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  THEMES,
  UI_SCALES,
  type Settings,
  type ThemeId,
} from '../../domain/workspace/settings.js';

const CURSOR_LABELS: Record<CursorStyle, string> = { block: '█ Bloco', bar: '▏ Barra', underline: '▁ Sublinhado' };

const THEME_LABELS: Record<ThemeId, { name: string; hint: string }> = {
  dark: { name: 'Escuro', hint: 'O tema original' },
  paper: { name: 'Papel pardo', hint: 'Bege claro, tom de papel kraft' },
};

const COLOR_LABELS: Record<keyof CustomColors, string> = {
  accent: 'Destaque',
  background: 'Fundo',
  panel: 'Paineis e terminais',
  text: 'Texto',
};
/** Abaixo disto (WCAG AA) o texto cansa de ler. */
const READABLE = 4.5;

export interface SettingsContext {
  readonly canUpdate: boolean;
  /** Consumo do Claude; o App mantem atualizado. */
  readonly usage: HTMLElement;
  /** Abre o seletor de imagem; o nome da copia, ou `null` se cancelou. */
  pickPhoto(): Promise<string | null>;
}

/**
 * Configuracoes de aparencia. Cada mudanca e aplicada na hora via `onChange`
 * (que tambem persiste), entao nao ha "salvar": fechar mantem o que esta na tela.
 */
export function openSettingsDialog(
  current: Settings,
  onChange: (settings: Settings) => void,
  { canUpdate, usage, pickPhoto }: SettingsContext,
): Promise<void> {
  return new Promise((resolve) => {
    let settings = current;

    const overlay = document.createElement('div');
    overlay.className = 'overlay settings-overlay';

    const modal = document.createElement('div');
    modal.className = 'modal settings';
    modal.innerHTML = `
      <h2>Configuracoes</h2>
      <section id="usage">
        <div class="settings-label">Consumo do Claude Code</div>
      </section>
      <section>
        <div class="settings-label">Tema</div>
        <div class="theme-options" id="themes"></div>
        <div class="preset-options" id="presets"></div>
      </section>
      <section>
        <div class="settings-label">Suas cores</div>
        <div class="color-fields" id="colors"></div>
        <div class="settings-hint" id="colors-hint"></div>
      </section>
      <section>
        <div class="settings-label">Foto de fundo</div>
        <div class="photo-row">
          <button type="button" id="photo-pick"></button>
          <button type="button" id="photo-remove">Remover</button>
        </div>
        <div class="slider-rows" id="photo-sliders"></div>
      </section>
      <section>
        <div class="settings-label">Fonte dos terminais e notas</div>
        <div class="font-row">
          <button type="button" id="font-dec" title="Diminuir">A−</button>
          <input type="range" id="font" min="${FONT_SIZE_MIN}" max="${FONT_SIZE_MAX}" step="1" />
          <button type="button" id="font-inc" title="Aumentar">A+</button>
          <span class="font-value" id="font-value"></span>
        </div>
        <div class="font-preview" id="font-preview">$ claude --continue   # Ola, mundo</div>
      </section>
      <section>
        <label class="settings-label" for="font-family">Fonte dos terminais</label>
        <input type="text" id="font-family" spellcheck="false" placeholder="${DEFAULT_FONT_FAMILY.replace(/"/g, '&quot;')}" />
        <div class="settings-hint">Familias separadas por virgula, a primeira instalada vale; vazio volta ao padrao.</div>
      </section>
      <section>
        <div class="settings-label">Cursor dos terminais</div>
        <div class="segmented" id="cursors"></div>
        <label class="check-row">
          <input type="checkbox" id="cursor-blink" />
          Piscando
        </label>
      </section>
      <section>
        <label class="settings-label" for="scrollback">Historico de cada terminal (linhas)</label>
        <input type="number" id="scrollback" min="${SCROLLBACK_MIN}" max="${SCROLLBACK_MAX}" step="1000" />
        <div class="settings-hint">Mais linhas, mais memoria por terminal. O historico salvo para restaurar a sessao guarda ate 5000.</div>
      </section>
      <section>
        <div class="settings-label">Tamanho da interface</div>
        <div class="segmented" id="scales"></div>
      </section>
      <section>
        <div class="settings-label">Vinculos</div>
        <label class="check-row">
          <input type="checkbox" id="show-links" />
          Na area livre, linha ligando cada nota e lista de tarefas ao terminal vinculado
        </label>
      </section>
      <section>
        <div class="settings-label">Atualizacoes</div>
        <label class="check-row">
          <input type="checkbox" id="check-updates" />
          Procurar versoes novas e baixar em segundo plano (instalar e sempre com voce)
        </label>
        <div class="settings-hint" id="updates-hint"></div>
      </section>
      <section>
        <div class="settings-label">Documentos</div>
        <label class="check-row">
          <input type="checkbox" id="written-docs" />
          Abrir numa aba o .md que o Claude criar no projeto
        </label>
      </section>
      <section>
        <label class="settings-label" for="editor">Editor ("Abrir no editor")</label>
        <input type="text" id="editor" spellcheck="false" placeholder="${DEFAULT_EDITOR}" />
        <div class="settings-hint">Programa e argumentos (ex.: <code>code</code>, <code>cursor</code>, <code>subl -n</code>); o diretorio do terminal vai no fim.</div>
      </section>
      <div class="modal-actions">
        <button type="button" id="reset">Restaurar padrao</button>
        <span class="spacer"></span>
        <button type="button" id="close" class="primary">Fechar</button>
      </div>`;

    modal.querySelector<HTMLElement>('#usage')!.append(usage);

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    const release = trapFocus(overlay);

    const themesBox = modal.querySelector<HTMLElement>('#themes')!;
    const fontInput = modal.querySelector<HTMLInputElement>('#font')!;
    const fontValue = modal.querySelector<HTMLElement>('#font-value')!;
    const fontPreview = modal.querySelector<HTMLElement>('#font-preview')!;
    const scalesBox = modal.querySelector<HTMLElement>('#scales')!;
    const showLinks = modal.querySelector<HTMLInputElement>('#show-links')!;
    showLinks.addEventListener('change', () => update({ showLinks: showLinks.checked }));
    const editorInput = modal.querySelector<HTMLInputElement>('#editor')!;
    editorInput.addEventListener('input', () => {
      editorInput.classList.toggle('invalid', !!editorInput.value.trim() && !editorArgv(editorInput.value, '.'));
    });
    // Vale ao sair do campo (ou Enter); vazio volta ao padrao.
    editorInput.addEventListener('change', () => {
      const value = editorInput.value.trim() || DEFAULT_EDITOR;
      if (editorArgv(value, '.')) update({ editorCommand: value });
    });

    const updatesInput = modal.querySelector<HTMLInputElement>('#check-updates')!;
    updatesInput.addEventListener('change', () => update({ checkUpdates: updatesInput.checked }));
    modal.querySelector<HTMLElement>('#updates-hint')!.textContent = canUpdate
      ? 'Pelas Releases do GitHub, a cada 6 horas. No .deb, instalar pede a senha de administrador.'
      : 'So vale para o app instalado pelo .deb ou AppImage; aqui ele roda pelo codigo (atualize com git pull).';
    const familyInput = modal.querySelector<HTMLInputElement>('#font-family')!;
    familyInput.addEventListener('change', () => update({ fontFamily: cleanFontFamily(familyInput.value) }));
    const blinkInput = modal.querySelector<HTMLInputElement>('#cursor-blink')!;
    blinkInput.addEventListener('change', () => update({ cursorBlink: blinkInput.checked }));
    const scrollbackInput = modal.querySelector<HTMLInputElement>('#scrollback')!;
    scrollbackInput.addEventListener('change', () => {
      const value = Number(scrollbackInput.value);
      if (Number.isFinite(value)) update({ scrollback: Math.round(Math.min(SCROLLBACK_MAX, Math.max(SCROLLBACK_MIN, value))) });
    });
    const cursorButtons = new Map<CursorStyle, HTMLButtonElement>();
    const cursorsBox = modal.querySelector<HTMLElement>('#cursors')!;
    for (const style of CURSOR_STYLES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = CURSOR_LABELS[style];
      btn.addEventListener('click', () => update({ cursorStyle: style }));
      cursorButtons.set(style, btn);
      cursorsBox.appendChild(btn);
    }

    const themeButtons = new Map<ThemeId, HTMLButtonElement>();
    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-option';
      btn.dataset.swatch = theme;
      btn.innerHTML = `
        <span class="theme-swatch"><span></span><span></span><span></span></span>
        <span class="theme-name">${THEME_LABELS[theme].name}</span>
        <span class="theme-hint">${THEME_LABELS[theme].hint}</span>`;
      btn.addEventListener('click', () => update({ theme, colors: NO_COLORS }));
      themeButtons.set(theme, btn);
      themesBox.appendChild(btn);
    }

    const presetButtons = COLOR_PRESETS.map(({ name, colors }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-option';
      const swatch = document.createElement('span');
      swatch.className = 'preset-swatch';
      swatch.style.background = `linear-gradient(90deg, ${colors.background} 0 34%, ${colors.panel} 34% 67%, ${colors.accent} 67%)`;
      btn.append(swatch, name);
      btn.addEventListener('click', () => update({ colors }));
      modal.querySelector('#presets')!.append(btn);
      return { btn, colors };
    });

    const colorFields = (Object.keys(COLOR_LABELS) as Array<keyof CustomColors>).map((key) => {
      const row = document.createElement('div');
      row.className = 'color-field';
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'color';
      label.append(input, COLOR_LABELS[key]);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '↺';
      reset.title = `${COLOR_LABELS[key]}: voltar a cor do tema`;
      reset.setAttribute('aria-label', reset.title);
      input.addEventListener('input', () => update({ colors: { ...settings.colors, [key]: input.value } }));
      reset.addEventListener('click', () => update({ colors: { ...settings.colors, [key]: null } }));
      row.append(label, reset);
      modal.querySelector('#colors')!.append(row);
      return { key, input, reset };
    });
    const colorsHint = modal.querySelector<HTMLElement>('#colors-hint')!;

    const photoPick = modal.querySelector<HTMLButtonElement>('#photo-pick')!;
    const photoRemove = modal.querySelector<HTMLButtonElement>('#photo-remove')!;
    const photoSliders = modal.querySelector<HTMLElement>('#photo-sliders')!;
    const updatePhoto = (patch: Partial<PhotoSettings>) => update({ photo: { ...settings.photo, ...patch } });
    photoPick.addEventListener('click', () => void pickPhoto().then((file) => {
      if (file) updatePhoto({ file });
    }));
    photoRemove.addEventListener('click', () => updatePhoto({ file: null }));
    const sliders = [
      { key: 'opacity', label: 'Opacidade da foto', range: PHOTO_OPACITY, step: 0.05, show: percent },
      { key: 'panelOpacity', label: 'Opacidade dos paineis', range: PANEL_OPACITY, step: 0.05, show: percent },
      { key: 'blur', label: 'Desfoque', range: PHOTO_BLUR, step: 1, show: (value: number) => `${value}px` },
    ] as const;
    const photoInputs = sliders.map(({ key, label, range, step, show }) => {
      const row = document.createElement('label');
      row.className = 'slider-row';
      const input = document.createElement('input');
      input.type = 'range';
      input.id = `photo-${key}`;
      input.min = String(range.min);
      input.max = String(range.max);
      input.step = String(step);
      const value = document.createElement('span');
      value.className = 'font-value';
      const text = document.createElement('span');
      text.textContent = label;
      row.append(text, input, value);
      input.addEventListener('input', () => updatePhoto({ [key]: Number(input.value) }));
      photoSliders.append(row);
      return () => {
        input.value = String(settings.photo[key]);
        value.textContent = show(settings.photo[key]);
      };
    });

    const writtenDocs = modal.querySelector<HTMLInputElement>('#written-docs')!;
    writtenDocs.addEventListener('change', () => update({ openWrittenDocs: writtenDocs.checked }));

    const scaleButtons = new Map<number, HTMLButtonElement>();
    for (const scale of UI_SCALES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${Math.round(scale * 100)}%`;
      btn.addEventListener('click', () => update({ uiScale: scale }));
      scaleButtons.set(scale, btn);
      scalesBox.appendChild(btn);
    }

    const render = () => {
      const palette = buildPalette(settings.theme, settings.colors);
      for (const [theme, btn] of themeButtons) btn.classList.toggle('active', theme === settings.theme && !palette.custom);
      for (const { btn, colors } of presetButtons) btn.classList.toggle('active', sameColors(colors, settings.colors));
      for (const { key, input, reset } of colorFields) {
        input.value = palette.colors[key];
        reset.disabled = settings.colors[key] === null;
      }
      const ratio = contrast(palette.colors.text, palette.colors.panel);
      colorsHint.classList.toggle('warning', ratio < READABLE);
      colorsHint.textContent = ratio < READABLE
        ? `Pouco contraste entre texto e paineis (${ratio.toFixed(1)}:1; o confortavel e a partir de 4,5:1).`.replace(/(\d)\.(\d:1;)/, '$1,$2')
        : 'Bordas e realces acompanham as cores escolhidas.';
      const hasPhoto = settings.photo.file !== null;
      photoPick.textContent = hasPhoto ? 'Trocar foto…' : 'Escolher foto…';
      photoRemove.hidden = !hasPhoto;
      photoSliders.hidden = !hasPhoto;
      for (const renderInput of photoInputs) renderInput();
      writtenDocs.checked = settings.openWrittenDocs;
      for (const [scale, btn] of scaleButtons) btn.classList.toggle('active', scale === settings.uiScale);
      fontInput.value = String(settings.fontSize);
      fontValue.textContent = `${settings.fontSize}px`;
      fontPreview.style.fontSize = `${settings.fontSize}px`;
      showLinks.checked = settings.showLinks;
      for (const [style, btn] of cursorButtons) btn.classList.toggle('active', style === settings.cursorStyle);
      blinkInput.checked = settings.cursorBlink;
      updatesInput.checked = settings.checkUpdates;
      if (document.activeElement !== familyInput) familyInput.value = settings.fontFamily === DEFAULT_FONT_FAMILY ? '' : settings.fontFamily;
      if (document.activeElement !== scrollbackInput) scrollbackInput.value = String(settings.scrollback);
      fontPreview.style.fontFamily = settings.fontFamily;
      if (document.activeElement !== editorInput) {
        editorInput.value = settings.editorCommand;
        editorInput.classList.remove('invalid');
      }
    };

    const update = (patch: Partial<Settings>) => {
      const next = { ...settings, ...patch };
      next.fontSize = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, next.fontSize));
      if (JSON.stringify(next) === JSON.stringify(settings)) return;
      settings = next;
      render();
      onChange(settings);
    };

    fontInput.addEventListener('input', () => update({ fontSize: Number(fontInput.value) }));
    modal.querySelector('#font-dec')!.addEventListener('click', () => update({ fontSize: settings.fontSize - 1 }));
    modal.querySelector('#font-inc')!.addEventListener('click', () => update({ fontSize: settings.fontSize + 1 }));
    // Paineis laterais abertos sao escolha de layout, nao de aparencia: ficam.
    modal.querySelector('#reset')!.addEventListener('click', () => update({
      ...defaultSettings(),
      agentsPanel: settings.agentsPanel,
      sidebar: settings.sidebar,
      collapsedWorkspaces: settings.collapsedWorkspaces,
    }));

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      release();
      resolve();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    };
    modal.querySelector('#close')!.addEventListener('click', close);
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) close();
    });
    document.addEventListener('keydown', onKey, true);

    render();
    modal.querySelector<HTMLButtonElement>('#close')!.focus();
  });
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function sameColors(a: CustomColors, b: CustomColors): boolean {
  return a.accent === b.accent && a.background === b.background && a.panel === b.panel && a.text === b.text;
}
