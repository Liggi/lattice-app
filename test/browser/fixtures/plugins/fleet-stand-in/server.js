// Stands in for a source outside Lattice: one item that waits, one it is working on, and one piece of news.
const at = (minutes) => Date.now() - minutes * 60_000;
const section = { id: 'print-shop', label: 'Print shop' };
const items = new Map([
  ['proof', { source: 'Print shop', kindLabel: 'Go-ahead', requestKind: 'go-ahead', title: 'Print 200 copies on the heavier paper?', reason: '', context: ['The lighter paper is out of stock until March'], priority: true, since: at(52), options: [{ id: 'yes', label: 'Print them' }, { id: 'no', label: 'Wait for March' }], section }],
  ['trim', { source: 'Print shop', kindLabel: 'Working', title: 'Trimming the last order', reason: '', priority: false, since: at(20), options: [], section, working: { since: at(20) } }],
  ['news', { source: 'Print shop', kindLabel: 'News', title: 'The shop is closed from 29 December to 2 January', reason: '', priority: false, since: at(190), options: [], section }],
]);
export default (host) => host.inbox.registerProvider({
  list: async () => [...items].map(([id, item]) => ({ id, ...item })),
  act: async (id) => { items.delete(id); },
  dismiss: async (id) => { items.delete(id); },
});
