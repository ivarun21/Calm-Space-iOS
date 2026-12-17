# Shared Wellness Toolkit Screens

The Student and Expert toolkits originally contained six identical copies of their screen implementations. The implementations now live in `src/features/toolkit/screens/` and are shared by **two different Expo Router routes**:

| Shared implementation | Student route | Expert route |
| --- | --- | --- |
| `src/features/toolkit/screens/mandala-editor.tsx` | `/student/mandala-editor` | `/expert/toolkit/mandala-editor` |
| `src/features/toolkit/screens/three-minute-gratitude.tsx` | `/student/three-minute-gratitude` | `/expert/toolkit/three-minute-gratitude` |
| `src/features/toolkit/screens/toolkit-breathing.tsx` | `/student/toolkit-breathing` | `/expert/toolkit/toolkit-breathing` |
| `src/features/toolkit/screens/toolkit-focus.tsx` | `/student/toolkit-focus` | `/expert/toolkit/toolkit-focus` |
| `src/features/toolkit/screens/toolkit-grounding.tsx` | `/student/toolkit-grounding` | `/expert/toolkit/toolkit-grounding` |
| `src/features/toolkit/screens/toolkit-movement.tsx` | `/student/toolkit-movement` | `/expert/toolkit/toolkit-movement` |

Each route has a tiny `.tsx` entry file that re-exports the shared default component. The original routes remain available and back navigation uses the active router stack.

## Maintenance

* Do not duplicate shared toolkit business logic back into route entries.
* A route entry should configure its route or re-export a feature screen; use `src/features/` for implementation.
* If Student and Expert behavior must differ later, provide explicit props via role-specific route entry points, not silent changes to shared behavior.
* Sensitive wellbeing notes currently require a separate privacy and local-storage audit. This refactor does **not** claim encrypted journal/gratitude storage or server-side authorization.
* Run `npx tsc --noEmit`, then test each toolkit route from Student and Expert accounts, including back navigation and any saved state.
