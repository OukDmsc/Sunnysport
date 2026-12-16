import { route } from '../lib.js';
import { authRoutes } from './auth.js';
import { shopRoutes } from './shop.js';
import { stadiumRoutes } from './stadium.js';
import { communityRoutes } from './community.js';
import { adminRoutes } from './admin.js';
import { aiRoutes } from './ai.js';
import { MEMBERSHIP_TIERS } from '../membership.js';

const configRoutes = [
  route('GET', '/api/health', () => ({ ok: true, club: 'Sunny Sport Club' })),
  route('GET', '/api/config', () => ({
    clubName: 'Sunny Sport Club',
    currency: process.env.CURRENCY || 'USD',
    aiEnabled: true,
    aiMode: process.env.OPENAI_API_KEY ? 'llm' : 'local',
    languages: ['en', 'km'],
    membershipTiers: MEMBERSHIP_TIERS
  }))
];

export const routes = [
  ...configRoutes,
  ...authRoutes,
  ...shopRoutes,
  ...stadiumRoutes,
  ...communityRoutes,
  ...adminRoutes,
  ...aiRoutes
];
