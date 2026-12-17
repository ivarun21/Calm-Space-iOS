# Calm Space - Expo Router Screen Map

This document reflects the structure introduced in the `refactor/project-structure` branch.
The `app/` directory is reserved for navigation routes and layout files.
Shared code, hooks, providers, and theme modules belong in `src/`.

## Route groups

```text
app/
  _layout.tsx                     Global providers and navigation
  (public)/
    index.tsx                     /  (login)
    student-register.tsx          /student-register
    reset-password.tsx            /reset-password
    help.tsx                      /help
    term.tsx                      /term
    settings/privacy.tsx          /settings/privacy
  student/
    (home)/                       Student landing and peer screen
    (community)/                  Community / peer clients
    (chat)/                       Conversations
    (sessions)/                   Peer schedule
    (wellbeing)/                  Journal, doodle and mood playlists
    (support)/                    Emergency and support resources
    (settings)/                   Profile and password settings
    (toolkit)/                    Guided wellness tools
  expert/
    _layout.tsx                   Expert stack
    (home)/                       Expert landing
    (consultations)/              Clients, chat and consultations
    (sessions)/                   Expert schedule
    (support)/                    Emergency and resources
    (settings)/                   Profile and password settings
    toolkit/(activities)/         Guided wellness tools
  admin/
    _layout.tsx                   Admin stack
    (dashboard)/                  Admin dashboard
    (settings)/                   Admin settings and location
```

## URL compatibility

Expo Router strips parenthesized route groups from URLs.
For example, `app/student/(chat)/message.tsx` continues to
serve `/student/message`, and
`app/expert/toolkit/(activities)/toolkit-focus.tsx` continues to
serve `/expert/toolkit/toolkit-focus`.

All 49 moved route files are mapped to their original public paths.
Existing `router.push('/student/...')` and similar public URL
references remain unchanged. Asset and relative module imports are
rebased for the relocated source files.

## Development rules

1. Keep screen files and `_layout.tsx` under `app/`.
2. Put business logic in `src/features/<feature>/`, reusable widgets in
   `src/components/`, services in `src/services/`.
3. Use route groups `(feature)` for organization without modifying URLs.
4. Before adding a file, verify its resulting URL is not a duplicate.
5. Test login to Student/Expert/Admin, deep links, back navigation,
   chat, bookings and toolkit screens after a route move.
6. Validate with `npx tsc --noEmit` and a full Android build.
7. Do not assume that route groups enforce permissions. Backend RLS
   and role authorization remain separate production requirements.

The route move does not connect to or modify the live Supabase database.
