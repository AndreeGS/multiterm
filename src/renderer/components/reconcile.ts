/** Deixa `parent` com um no por item, na ordem, criando e removendo so o que mudou. */
export function reconcile<Item, Node extends { readonly element: HTMLElement }>(
  parent: HTMLElement,
  nodes: Map<string, Node>,
  items: readonly Item[],
  keyOf: (item: Item) => string,
  create: (item: Item) => Node,
  update: (node: Node, item: Item) => void,
): void {
  const keep = new Set(items.map(keyOf));
  for (const [key, node] of nodes) {
    if (keep.has(key)) continue;
    node.element.remove();
    nodes.delete(key);
  }
  items.forEach((item, index) => {
    const key = keyOf(item);
    let node = nodes.get(key);
    if (!node) {
      node = create(item);
      nodes.set(key, node);
    }
    if (parent.children[index] !== node.element) parent.insertBefore(node.element, parent.children[index] ?? null);
    update(node, item);
  });
}
