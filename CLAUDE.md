# Project notes for Claude

Photo dump to Instagram post, fully client-side. Vite + React 18 + TypeScript, npm.

## Commands

- `npm run dev`: dev server on port 5183
- `npm run typecheck`: must pass before any commit
- `npm run build`: type-check, then production build

## Rules that keep the design intact

- `Moment` in `src/types.ts` is the one generic unit. Do not add trip-only fields or screens; a new use case is a new `Kind` plus its questions in `src/lib/moment.ts`.
- Screens 1 to 3 are shared by every format. Format-specific UI lives only in `Arrange.tsx` and `Finish.tsx`.
- `src/lib/` stays free of React and of network calls. Nothing about the user's photos leaves the device. The one exception is AI: `src/ai/` posts small previews (never full-size photos) to this app's own server. Location goes only to the `places` route, which names stops from GPS plus photos (Harshit's call, 2026-12-15); every other route gets no location, and `server/ai/` calls Anthropic with the key from `ANTHROPIC_API_KEY`. The key never goes to the browser. A new AI feature is a new route in `server/ai/`.
- Captions use only fields on `Moment`. Never invent a detail the user did not give or the photos did not carry.
- UI copy: no emoji, no "trip" wording outside trip-specific data.
- The app's name lives only in `src/brand.ts`.

## Checking a change

Load a sample set from the first screen (trip, meal out, event) and walk all six screens. The design reference is the mock canvas: https://claude.ai/artifact/2aySfYuX6do2DfzD3SFLKF
