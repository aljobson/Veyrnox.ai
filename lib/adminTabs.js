// Navigation uses the server's permission projection; SQL remains authoritative.
export const ADMIN_TABS = Object.freeze([
  { id: 'users', label: 'Customers', permission: 'users.read', built: true },
  { id: 'payments', label: 'Payments and analytics', permission: 'payments', built: true },
  { id: 'changes', label: 'Changes', permission: 'changes.read', built: true },
  { id: 'affiliates', label: 'Affiliates', permission: 'affiliates', built: true },
  { id: 'endpoints', label: 'Endpoints', permission: 'endpoints', built: true },
  { id: 'roles', label: 'Roles', permission: 'roles.write', built: true },
  { id: 'switches', label: 'On/off switches', permission: 'switches.write', built: true },
  { id: 'plans', label: 'Plans and features', permission: 'plans.read', built: true },
  { id: 'traffic', label: 'Traffic', permission: 'traffic', built: true },
  { id: 'support', label: 'Support', permission: 'support', built: true },
  { id: 'music-voices', label: 'Music voice review', permission: 'music_voices.review', built: true },
]);
const EXISTING = ['violations', 'appeals', 'reports', 'webhooks', 'security', 'cinema'];
export function visibleAdminTabs({ isAdmin = false, permissions = [] } = {}) {
  if (!isAdmin) return [];
  return [
    ...ADMIN_TABS.filter(tab => tab.built && permissions.includes(tab.permission)),
    // Hiding a link does not retrofit authorization onto these existing routes.
    ...EXISTING.filter(id => permissions.includes(id)).map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) })),
  ];
}

/** The same sections by the job they do. A section missing here would be unreachable; tests/adminOverview.test.mjs checks. */
export const ADMIN_GROUPS = Object.freeze([
  { title: 'Customers', items: [
    { id: 'users', note: 'Accounts, balances and credit grants' },
    { id: 'support', note: 'Ticket inbox and replies' },
    { id: 'affiliates', note: 'Creator sales, payments and referrals' },
  ] },
  { title: 'Money', items: [
    { id: 'payments', note: 'Subscriptions and pack sales' },
    { id: 'plans', note: 'What is on sale' },
  ] },
  { title: 'Platform', items: [
    { id: 'switches', note: 'Pause or start parts of the product' },
    { id: 'traffic', note: 'Page views by day and country' },
    { id: 'endpoints', note: 'Every route and its calls' },
    { id: 'webhooks', note: 'Deliveries from providers' },
    { id: 'changes', note: 'What administrators changed' },
  ] },
  { title: 'Content and safety', items: [
    { id: 'reports', note: 'Reported content' },
    { id: 'violations', note: 'Warnings and takedowns' },
    { id: 'appeals', note: 'Decisions people contest' },
    { id: 'music-comments', label: 'Music comments', permission: 'reports', note: 'Comments waiting for approval' },
    { id: 'music-voices', note: 'Voice ownership requests' },
    { id: 'cinema', note: 'Creators, films and voting' },
  ] },
  { title: 'Access', items: [
    { id: 'roles', note: 'Who can do what here' },
    { id: 'security', note: 'Alerts and refused sign-ins' },
  ] },
]);
const describe = item => {
  const tab = ADMIN_TABS.find(t => t.id === item.id);
  return { permission: tab?.permission || item.id, label: tab?.label || item.id[0].toUpperCase() + item.id.slice(1), ...item, href: `/app/admin/${item.id}` };
};
/** Groups with only the sections these permissions open. Null permissions (not known yet, or unreadable) keep every link: SQL decides. */
export function adminGroups(permissions) {
  return ADMIN_GROUPS.map(group => ({ ...group, items: group.items.map(describe).filter(item => !permissions || permissions.includes(item.permission)) }))
    .filter(group => group.items.length > 0);
}
