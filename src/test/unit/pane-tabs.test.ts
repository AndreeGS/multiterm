import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { moveTab, parsePaneTabs, sortBySaved, splitTabs, tabPages, unsplit, type PaneTabs } from '../../domain/workspace/pane-tabs.js';

const tabs = (order: string, ...splits: Array<[string, string]>): PaneTabs => ({ order: [...order], splits });
const order = (value: PaneTabs) => value.order.join('');

describe('ordem das abas', () => {
  it('move para antes de outra ou para o fim', () => {
    assert.equal(order(moveTab(tabs('abcd'), 'd', 'b')), 'adbc');
    assert.equal(order(moveTab(tabs('abcd'), 'a', 'd')), 'bcad');
    assert.equal(order(moveTab(tabs('abcd'), 'a', null)), 'bcda');
    assert.equal(order(moveTab(tabs('abcd'), 'b', 'b')), 'abcd');
    assert.equal(order(moveTab(tabs('ab'), 'x', 'a')), 'ab');
  });

  it('o par anda junto e nao e aberto por quem chega', () => {
    assert.equal(order(moveTab(tabs('abcd', ['b', 'c']), 'c', 'a')), 'bcad');
    assert.equal(order(moveTab(tabs('abcd', ['b', 'c']), 'd', 'c')), 'adbc');
    assert.equal(order(moveTab(tabs('abcd', ['b', 'c']), 'b', 'c')), 'abcd');
  });

  it('ordem salva primeiro; desconhecidos no fim, como vieram', () => {
    assert.deepEqual(sortBySaved(['x', 'a', 'y', 'b'], ['b', 'sumiu', 'a']), ['b', 'a', 'x', 'y']);
  });
});

describe('abas divididas', () => {
  it('dividir deixa as duas vizinhas e desfaz os pares antigos', () => {
    const result = splitTabs(tabs('abcd', ['a', 'b'], ['c', 'd']), 'a', 'd');
    assert.equal(order(result), 'adbc');
    assert.deepEqual(result.splits, [['a', 'd']]);
    assert.deepEqual(unsplit(result.splits, 'd'), []);
  });

  it('cada pagina e um painel ou um par; par incompleto vira aba comum', () => {
    assert.deepEqual(tabPages(['a', 'b', 'c'], [['b', 'c']]), [['a'], ['b', 'c']]);
    assert.deepEqual(tabPages(['a', 'b'], [['b', 'c']]), [['a'], ['b']]);
  });

  it('do disco: descarta lixo, repetidos e pares que se sobrepoem', () => {
    assert.deepEqual(parsePaneTabs({ order: ['a', 1, 'a', '', 'b'], splits: [['a', 'b'], ['b', 'c'], ['d', 'd'], 'x', ['e']] }),
      { order: ['a', 'b'], splits: [['a', 'b']] });
    assert.deepEqual(parsePaneTabs('x'), { order: [], splits: [] });
  });
});
