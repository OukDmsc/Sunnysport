const iconShapes = {
  user: [
    ['circle', { cx: '12', cy: '8', r: '4' }],
    ['path', { d: 'M5 21a7 7 0 0 1 14 0' }]
  ],
  medal: [
    ['circle', { cx: '12', cy: '8', r: '6' }],
    ['path', { d: 'm8.2 13.2-1.3 8 5.1-2.7 5.1 2.7-1.3-8' }]
  ],
  crown: [
    ['path', { d: 'm2 8 5 4 5-8 5 8 5-4-2 12H4L2 8Z' }],
    ['path', { d: 'M4 16h16' }]
  ],
  gem: [
    ['path', { d: 'M6 3h12l4 6-10 12L2 9l4-6Z' }],
    ['path', { d: 'M2 9h20M6 3l2 6 4 12 4-12 2-6' }]
  ],
  'code-2': [
    ['path', { d: 'm16 18 6-6-6-6M8 6l-6 6 6 6m6-16-4 20' }]
  ],
  'shield-check': [
    ['path', { d: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z' }],
    ['path', { d: 'm9 12 2 2 4-4' }]
  ],
  shield: [
    ['path', { d: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z' }]
  ],
  'briefcase-business': [
    ['rect', { x: '3', y: '7', width: '18', height: '14', rx: '2' }],
    ['path', { d: 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18m-11 0v2h4v-2' }]
  ]
};

export const ROLE_IDENTITIES = {
  user: {
    key: 'user', group: 'role', label: 'Simple user', icon: 'user', accent: '#64748B',
    font: 'ui-sans-serif, system-ui, sans-serif',
    welcome: 'Your club, your way.', description: 'Book, shop and find your community.',
    navLabel: 'Profile'
  },
  bronze: {
    key: 'bronze', group: 'membership', label: 'Bronze member', icon: 'medal', accent: '#8C4F30',
    font: 'ui-serif, Georgia, serif',
    welcome: 'Welcome, Bronze member.', description: 'Save 5% on eligible orders and bookings.',
    benefit: '5% member savings', navLabel: 'Membership'
  },
  silver: {
    key: 'silver', group: 'membership', label: 'Silver member', icon: 'medal', accent: '#5D7084',
    font: 'ui-sans-serif, system-ui, sans-serif',
    welcome: 'Welcome, Silver member.', description: 'Save 10% on eligible orders and bookings.',
    benefit: '10% member savings', navLabel: 'Membership'
  },
  gold: {
    key: 'gold', group: 'membership', label: 'Gold member', icon: 'crown', accent: '#987000',
    font: 'ui-serif, Georgia, serif',
    welcome: 'Welcome, Gold member.', description: 'Save 15% on eligible orders and bookings.',
    benefit: '15% member savings', navLabel: 'Membership'
  },
  diamond: {
    key: 'diamond', group: 'membership', label: 'Diamond member', icon: 'gem', accent: '#087C91',
    font: 'ui-sans-serif, system-ui, sans-serif',
    welcome: 'Welcome, Diamond member.', description: 'Save 20% on eligible orders and bookings.',
    benefit: '20% member savings', navLabel: 'Membership'
  },
  dev: {
    key: 'dev', group: 'role', label: 'Developer', icon: 'code-2', accent: '#7C3AED',
    font: 'ui-monospace, "Cascadia Code", monospace',
    welcome: 'Developer workspace ready.', description: 'Technical status and approved operations.',
    navLabel: 'Developer', workspaceTabs: ['overview', 'products', 'pitches', 'bookings', 'orders', 'alerts', 'players', 'team-requests', 'users', 'system']
  },
  owner: {
    key: 'owner', group: 'role', label: 'Owner', icon: 'shield-check', accent: '#6F5519',
    font: 'ui-serif, Georgia, serif',
    welcome: 'Owner workspace ready.', description: 'Executive operations and role controls.',
    navLabel: 'Owner', workspaceTabs: ['overview', 'products', 'pitches', 'bookings', 'orders', 'alerts', 'players', 'team-requests', 'users']
  },
  admin: {
    key: 'admin', group: 'role', label: 'Administrator', icon: 'shield', accent: '#B33535',
    font: 'ui-sans-serif, system-ui, sans-serif',
    welcome: 'Administration workspace ready.', description: 'Member and club operations.',
    navLabel: 'Admin', workspaceTabs: ['overview', 'products', 'pitches', 'bookings', 'orders', 'alerts', 'players', 'team-requests', 'users']
  },
  staff: {
    key: 'staff', group: 'role', label: 'Staff', icon: 'briefcase-business', accent: '#16803F',
    font: 'ui-sans-serif, system-ui, sans-serif',
    welcome: 'Operations workspace ready.', description: 'Shop, stadium and community operations.',
    navLabel: 'Operations', workspaceTabs: ['overview', 'products', 'pitches', 'bookings', 'orders', 'alerts', 'players', 'team-requests']
  }
};

export function identityFor(user) {
  if (user?.role === 'user' && user.membership?.id && ROLE_IDENTITIES[user.membership.id]?.group === 'membership') {
    return ROLE_IDENTITIES[user.membership.id];
  }
  return ROLE_IDENTITIES[user?.role] || ROLE_IDENTITIES.user;
}

export function workspaceTabsFor(user) {
  return ROLE_IDENTITIES[user?.role]?.workspaceTabs || [];
}

export function roleIcon(identityOrKey, className = 'role-icon') {
  const identity = typeof identityOrKey === 'string'
    ? ROLE_IDENTITIES[identityOrKey]
    : identityOrKey;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attributes] of iconShapes[identity?.icon] || iconShapes.user) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    svg.append(element);
  }
  return svg;
}
