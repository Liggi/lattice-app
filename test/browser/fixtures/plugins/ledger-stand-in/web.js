// The real ledger's badge is a bare number, so this one's is too.
export default (web) => {
  web.page('', () => 'Ledger', { title: 'Ledger' });
  web.sidebarLink({ label: 'Ledger', path: '', section: 'inbox', useBadge: () => '2' });
};
