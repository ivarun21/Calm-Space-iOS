# Calm Space — Source Structure and Migration

## Current structure (incremental migration)

```text
app/                            Expo Router routes (keep at root)
src/
  features/
    community/
      types.ts                  Community domain models
  services/
    supabase/
      client.ts                 Supabase client and session storage adapter
  shared/
    utils.ts                    Shared formatting and utility functions
  theme/
    colors.ts                   Application color tokens
components/                     Existing components (migrate in batches)
hooks/                          Existing hooks
providers/                      Existing context providers
api/                            Existing API integrations
lib/                            Legacy compatibility exports and other utilities
constants/                      Legacy compatibility exports and other constants
types/                          Legacy compatibility exports and other types
assets/                         Static assets and fonts
supabase/functions/             Deno Edge Functions (separate TypeScript toolchain)
supabase/migrations/            Database changes; not deployed from this refactor
docs/development/               Developer onboarding and architecture docs
android/                        Local Expo-generated Android directory (gitignored)
```

## Compatibility policy

Existing imports such as `@/lib/supabase`, `@/lib/utils`,
`@/constants/Colors`, and `@/types/Community` continue to work
through small re-export files. New modules can import directly from
`@/src/services/supabase/client`, `@/src/shared/utils`,
`@/src/theme/colors`, and `@/src/features/community/types`.

Do not move `app/`: Expo Router uses it as the routing entry point.
Move remaining modules in small batches, keeping app behavior unchanged,
and verify import resolution, unit tests, Android builds, and runtime
navigation before deleting any compatibility exports.

## Security and release constraints

* Supabase dashboard access is not currently available. No live RLS,
  authorization or database connectivity check is claimed here.
* Keep keys, real environment files and signing credentials out of Git.
* A publishable/anon Supabase key does **not** grant privileged access.
  Privileged operations must enforce backend authorization and RLS.
* The existing `android/` folder is generated locally and excluded by
  `.gitignore`. A reproducible native build strategy and release
  signing setup must be verified before producing the Play Store AAB.
* Supabase Edge Functions run on Deno and are excluded from the app's
  TypeScript check; test them separately.

## Developer checks

```powershell
npm ci
npx tsc --noEmit
npm run lint
```

Verify that current `main` and the restructure branch still build before
merging. This step is source organization, not a full security audit.

## Organized Expo Router screens

The `app/` directory now groups routes under `(public)`, plus feature groups within `student/`, `expert/` and `admin/`. Group names in parentheses do **not** change screen URLs. See [ROUTES.md](./ROUTES.md) for the complete screen organization and validation checklist.
