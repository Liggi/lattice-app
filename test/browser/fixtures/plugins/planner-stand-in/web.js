// Only the place the real Planner asks for in the sidebar.
export default (web) => {
  web.page('', () => 'A stand-in. The real Planner opens here.', { title: 'Planner' });
  web.sidebarLink({ label: 'Planner', path: '', section: 'top' });
};
