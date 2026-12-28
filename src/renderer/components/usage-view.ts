import { totalTokens, type ModelBreakdown, type UsageSummary, type UsageTotals } from '../../domain/usage/types.js';
import { button, el } from './panel.js';

/**
 * Consumo local de tokens do Claude Code, lido das transcricoes em ~/.claude;
 * aparece nas configuracoes.
 *
 * Deliberadamente rotulado como "consumo": o percentual do limite semanal/diario
 * do plano nao existe em nenhum arquivo local — vem do servidor, e so o
 * `/usage` dentro do Claude Code mostra.
 */
export class UsageView {
  readonly element = el('div', 'usage');

  constructor(private readonly onRefresh: () => void) {
    this.element.textContent = 'Lendo as conversas do Claude Code…';
  }

  /** O App busca e assina o resumo uma vez so e repassa para ca. */
  render(summary: UsageSummary): void {
    if (!summary.available) {
      this.element.textContent = 'Nenhuma conversa do Claude Code nesta maquina.';
      return;
    }
    const open = this.element.querySelector('details')?.open ?? false;

    const periods = el('div', 'usage-periods');
    periods.append(period('Hoje', summary.today), period('Ultimos 7 dias', summary.week));

    const details = el('details', '');
    details.open = open;
    const title = el('summary', '');
    title.textContent = 'Por modelo';
    details.append(title, models('Hoje', summary.todayByModel), models('Ultimos 7 dias', summary.weekByModel));

    const notes = el('div', 'settings-hint');
    notes.textContent = 'Custo estimado pela tabela publica da API. Nao e o percentual do limite do plano: ' +
      'esse so o /usage do Claude mostra.' +
      (summary.unpricedModels.length > 0 ? ` Sem preco na tabela (custo nao contado): ${summary.unpricedModels.join(', ')}.` : '');

    const foot = el('div', 'usage-foot');
    const updated = el('span', '');
    updated.textContent = `Atualizado as ${new Date(summary.updatedAt).toLocaleTimeString('pt-BR')}`;
    foot.append(updated, button('Atualizar agora', 'Ler as conversas de novo', () => this.onRefresh()));

    this.element.replaceChildren(periods, details, notes, foot);
  }
}

function period(name: string, totals: UsageTotals): HTMLElement {
  const box = el('div', 'usage-period');
  const label = el('span', 'usage-name');
  label.textContent = name;
  const cost = el('span', 'usage-cost');
  cost.textContent = money(totals.costUsd);
  const tokens = el('span', 'usage-tokens');
  tokens.textContent = `${formatTokens(totalTokens(totals))} tokens · ${totals.requests} respostas`;
  box.append(label, cost, tokens);
  return box;
}

function models(name: string, breakdown: readonly ModelBreakdown[]): HTMLElement {
  const box = el('div', 'usage-models');
  const heading = el('div', 'usage-name');
  heading.textContent = name;
  box.append(heading);
  for (const { model, totals } of breakdown) {
    const row = el('div', 'usage-model');
    const label = el('span', '');
    label.textContent = model;
    const value = el('span', '');
    value.textContent = `${formatTokens(totalTokens(totals))} · ${money(totals.costUsd)}`;
    row.title = `entrada ${formatTokens(totals.inputTokens)} · saida ${formatTokens(totals.outputTokens)}\n` +
      `cache: escrita ${formatTokens(totals.cacheWriteTokens)} · leitura ${formatTokens(totals.cacheReadTokens)}`;
    row.append(label, value);
    box.append(row);
  }
  if (breakdown.length === 0) box.append('Nada ainda.');
  return box;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return `${value}`;
}

export function money(value: number): string {
  return `US$ ${value.toFixed(2).replace('.', ',')}`;
}
