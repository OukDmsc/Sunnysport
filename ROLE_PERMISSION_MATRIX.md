# Role Permission Matrix

## Data Separation

`users.role` stores one of `user`, `staff`, `admin`, `owner`, or `dev`. `users.membership_tier` stores `none`, `bronze`, `silver`, `gold`, or `diamond`. Bronze, Silver, Gold, and Diamond are membership tiers, not authorization roles.

## Matrix

| Capability | User | Bronze/Silver/Gold/Diamond | Staff | Admin | Owner | Developer |
|---|---:|---:|---:|---:|---:|---:|
| Shop, cart, own orders | Yes | Yes | Yes | Yes | Yes | Yes |
| Stadium availability, own bookings | Yes | Yes | Yes | Yes | Yes | Yes |
| Public players/teams/community | Yes | Yes | Yes | Yes | Yes | Yes |
| Manage shop inventory and pitches | No | No | Yes | Yes | Yes | Yes |
| Process bookings/orders | No | No | Yes | Yes | Yes | Yes |
| Manage player/roster/team requests | No | No | Yes | Yes | Yes | Yes |
| View operational dashboard/activity/alerts | No | No | Yes | Yes | Yes | Yes |
| View sanitized user directory | No | No | No | Yes | Yes | Yes |
| Set membership tier for others | No | No | No | Yes | Yes | Yes |
| Block/unblock users | No | No | No | Yes, within target policy | Yes | No |
| Assign any account role to another account | No | No | No | Yes | Yes | Yes |
| Create accounts with privileged roles | No | No | No | No | Yes | No |
| View safe technical health/config diagnostics | No | No | No | No | No | Yes |
| Read secrets, raw tokens, or production logs | No | No | No | No | No | No |
| Gain permission from membership tier | No | No | No | No | No | No |

## Server Enforcement

- API middleware validates the current database-backed session user on protected requests.
- Staff operations use explicit staff/admin/owner/dev allowances.
- Account management uses explicit roles, not rank-only assumptions.
- Dev, Admin, and Owner may change roles and membership tiers for other accounts. Self-role and self-tier changes remain prohibited.
- Only Owner may create accounts with Admin, Owner, or Developer roles; Admin may create Staff and Dev cannot create accounts.
- Admin and Owner may change account status; Dev cannot.
- Developer may access the sanitized account directory, listed staff/operational routes, and safe diagnostics. The directory omits email. Dev cannot create accounts, change status, or access Owner-only controls or secrets.
- Users cannot change their own role, block themselves, or assign themselves tiers.
- Client navigation and hidden controls are usability only; direct API calls remain guarded server-side.

## RLS Note

This application uses `pg` to connect from server code and no Supabase Auth identity/RLS policies are present in the repository. Do not claim RLS enforcement is implemented. Direct client access to the database must remain disabled; if Supabase REST access is added later, define and test RLS policies before exposing it.
