// Membership is separate from relationships: a link can mean ally/enemy/etc.
// Only a single membership is nested; shared members remain visible at the root.
export const RELATION_PARENT_KINDS = Object.freeze({
  state: [], organization: ['state'], faction: ['state'], group: ['state', 'organization', 'faction'],
  hero: ['state', 'organization', 'faction', 'group'], npc: ['state', 'organization', 'faction', 'group'],
  character: ['state', 'organization', 'faction', 'group'], place: ['state', 'organization', 'faction', 'group'],
});
export function relationParents(node, nodes) {
  const allowed = RELATION_PARENT_KINDS[node.kind] || [];
  const ids = Array.isArray(node.parentIds) ? node.parentIds : [];
  return [...new Set(ids)].map(id => nodes.find(n => n.id === id)).filter(p => p && p.id !== node.id && allowed.includes(p.kind));
}
export function relationHierarchy(nodes) {
  const roots = [], children = new Map(nodes.map(n => [n.id, []]));
  for (const node of nodes) {
    const parents = relationParents(node, nodes);
    if (parents.length === 1) children.get(parents[0].id).push(node);
    else roots.push(node);
  }
  return { roots, children };
}
