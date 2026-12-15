# Social Sizzle

**Turns a camera-roll dump into a finished Instagram post in under a minute.**

Drop in every photo and clip from a trip, a meal out or an event. Social Sizzle picks the best shots, works out what happened and where, and hands back a ready-to-share reel, story, seamless carousel or post, with music and a caption. The app makes the choices; you react to the result.

## Key features

- **Best shots, picked for you.** Lookalikes are grouped and the best of each kept. Blurry, dark and closed-eye shots are set aside (never deleted). Tilted photos are turned upright.
- **Knows the moment.** Reads capture time and GPS (JPEG, HEIC, iPhone video), names places offline, and guesses the kind of moment (trip, meal, event and more), all editable.
- **Four formats, one flow.** Reel, story, seamless carousel (one collage cut into swipeable slides) or single post, each laid out automatically.
- **Real exports.** Reels and stories export as MP4 with music; stills export as images.
- **Music that fits.** 50+ licensed instrumental tracks, chosen by mood and energy to match the set.
- **Captions.** Short, casual post captions built only from what the photos and the user gave, never invented details.
- **Private by default.** Photos are processed in the browser. Only small previews go to the AI, never full-size photos.

## How AI is used

AI runs through **Claude Sonnet 5.5** (`claude-sonnet-5-5`), called from a small server-side proxy (`server/ai/`, a Vite plugin) so the API key never reaches the browser. Each feature is one fixed-prompt route, rate-limited per visitor:

| Route | What it does |
| --- | --- |
| `details` | Guesses the kind of moment, name and type from up to 16 small previews |
| `places` | Names each stop precisely ("Pangong Lake") from GPS plus previews; the only route that sees location |
| `chapters` | Titles each chapter of the reel and story from what the photos show |
| `captions` | Writes the post caption |
| `upright` | Spots sideways or upside-down photos |

Without a key, the app still works end to end with on-device guesses and templates.

## Setup and run

Requires Node 18+.

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev                  # http://localhost:5183
```

`.env.local` (read by the server only):

```bash
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_WORKSPACE_ID=wrkspc_...   # optional: only if the key is not scoped to one workspace
```

No photos handy? The first screen has three sample sets (a trip, a meal out, an event).

Other commands: `npm run typecheck`, `npm run build`, `npm run preview`.

## Testing on a phone

The photo picker, video encoding and sharing need a secure (HTTPS) page, so expose the dev server through a tunnel, for example:

```bash
cloudflared tunnel --url http://localhost:5183
```

Open the printed `https://….trycloudflare.com` URL on the phone. The quick-tunnel URL changes each time it restarts. On iPhone, turn on **Options > Location** in the photo picker, or iOS strips GPS from the photos.

## Tech stack

- **Frontend:** React 18, TypeScript, Vite
- **AI:** Anthropic SDK, Claude Sonnet 5.5, server-side proxy as a Vite plugin
- **Vision on device:** MediaPipe Tasks (face landmarks for closed eyes, image embeddings for lookalikes), plus hand-written sharpness, brightness and hash checks
- **Media:** WebCodecs via Mediabunny for MP4 and AAC, libheif-js for HEIC
- **Places:** offline GeoNames list (about 29,000 places), lazy-loaded

## Project layout

- `src/screens/`: the six screens (Dump, Picks, Details, Choose, Arrange, Finish)
- `src/lib/`: plain TypeScript, no React, no network (analysis, curation, layouts, rendering)
- `src/ai/`: browser side of the AI routes
- `server/ai/`: the AI proxy, one file per route
- `src/types.ts`: `Moment`, the one generic data model for every kind of moment

## Credits

- **Music:** tracks by Kevin MacLeod ([incompetech.com](https://incompetech.com)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Excerpted and faded; see `public/music/README.md`. The app adds the credit line to each export.
- **Place names:** [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), via the `cities.json` and `all-the-cities` npm packages.
- **On-device vision:** [MediaPipe](https://ai.google.dev/edge/mediapipe) by Google, Apache 2.0.
- **AI:** [Claude](https://www.anthropic.com/claude) by Anthropic.
