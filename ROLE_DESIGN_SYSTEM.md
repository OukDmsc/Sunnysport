# Role Design System

## Scope

This design system builds on the current vanilla-JavaScript PWA. Account authorization roles and membership tiers remain separate data concepts. UI styling is derived from the authenticated `/api/auth/me` response and is never an authorization source.

## Identity Model

The app has five account roles and four membership identities, producing nine visual identities without inventing four privileged account roles:

| Identity | Stored value | Icon | Accent | Experience |
|---|---|---|---|---|
| Simple User | `role=user`, no tier | User | Slate `#64748B` | Minimal community, shop, booking and profile |
| Bronze | `role=user`, `membership_tier=bronze` | Medal | Bronze `#8C4F30` | Warm member identity; 5% benefit badge |
| Silver | `role=user`, `membership_tier=silver` | Medal | Silver `#5D7084` | Refined neutral identity; 10% benefit badge |
| Gold | `role=user`, `membership_tier=gold` | Crown | Gold `#987000` | Premium identity; 15% benefit badge |
| Diamond | `role=user`, `membership_tier=diamond` | Gem | Diamond Blue `#087C91` | VIP identity; 20% benefit badge |
| Developer | `role=dev` | Code-2 | Purple `#7C3AED` | Technical workspace and non-secret runtime diagnostics |
| Owner | `role=owner` | Shield-check | Dark Gold `#6F5519` | Executive operations and full authorized role controls |
| Admin | `role=admin` | Shield | Red `#B33535` | User, membership and moderation operations within policy |
| Staff | `role=staff` | Briefcase-business | Emerald `#16803F` | Shop, pitch, booking, order, roster and request operations |

Unassigned membership is the simple slate identity. A member can have an account role plus a tier, but tier styling only changes presentation and benefits; it never grants permissions.

## Central Configuration

`public/js/role-design.js` is the single source for identity names, icon identifiers, accents, descriptions, welcome copy, and navigation groups. Icons are consistent 20px/1.8-stroke inline SVGs; no emoji is used as the primary role symbol. All labels remain accessible with text and `aria-label`.

## Navigation And Dashboard

- Public user: Home, Shop, Stadium, Community, Profile.
- Bronze/Silver/Gold/Diamond: same authorization navigation as User, with tier badge and benefit summary.
- Staff: existing Admin panel operations tabs: overview, shop, pitches, bookings, orders, team requests, player/roster management, alerts.
- Admin: Staff operations plus account listing, membership and permitted moderation/role changes.
- Owner: all existing authorized operations plus full role management and role-policy visibility.
- Developer: technical workspace identity, sanitized account directory with role and membership editing for other accounts, and safe health/config diagnostics; it does not receive status-management or account-creation powers. There is no current log storage, API key viewer, or observability service, so none will be fabricated or exposed.

The existing routes remain in place. The dashboard identity header and tab visibility adapt to the verified role, while the API independently enforces every protected operation.
The mobile bottom navigation keeps Home, Shop, Stadium, Community, and Profile; staff identities receive an additional Workspace item rather than losing public navigation.

## Theme Tokens

Role and tier identity keys are stored as `body[data-account-role]`, `body[data-membership]`, and `body[data-identity]`. Accent, tint, and font tokens are set from verified `/api/auth/me` data on the document root. An assigned tier controls the member identity; account permissions continue to derive from the separate database role. Contrast and readable text do not depend on color alone.

Typography remains system-font based to avoid adding a blocking third-party font request. Headings, spacing, controls and status states use the existing design tokens. Motion is subtle and disabled under `prefers-reduced-motion`.

## Refresh Behavior

- The server's `/api/auth/me` response is authoritative.
- A refresh runs when a tab becomes visible or focused, and a 30-second poll runs only while visible.
- A same-origin `BroadcastChannel` announces local role/session changes to sibling tabs; each receiver re-fetches `/api/auth/me` instead of trusting the message payload.
- On role or tier change, theme, profile identity, header navigation, welcome identity and current route are refreshed.
- API role checks always use the user row read from PostgreSQL; browser state/localStorage never grants access.

Supabase Realtime is not used in this repository. Polling plus focus refresh is the fallback; add Realtime only if the product later needs sub-second updates and an authenticated database-backed subscription design.
