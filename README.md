# Social Sizzle

Turn a dump of photos into a finished Instagram reel, story, seamless carousel or post in a few taps.
Everything runs in the browser: no server, no uploads, no accounts.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5183. No photos handy? The first screen has three sample sets (a trip, a meal out, an event).

## The flow

1. **Dump**: add every photo you shot, unsorted.
2. **Best shots**: lookalikes are grouped and the best of each is kept; blurry and dark shots are set aside. Nothing is deleted.
3. **Details**: what it was, where and when are read from the photos. Three optional questions add who, the highlight and the voice.
4. **Format**: reel, story, seamless carousel (one collage cut into swipeable slides) or post.
5. **Arrange**: the layout that format needs (chapters, frames, slides or a hero shot).
6. **Finish**: export the files, and copy a caption written from the details.

Screens 1 to 3 are shared. The format chosen on screen 4 decides what screens 5 and 6 show.

## AI setup

Copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`. The dev server picks it up on its own. Every visitor then gets the AI features, with no key to enter.

## How it is built

- `src/types.ts`: the data model. The central type is `Moment` (kind, name, places, time span, who, highlight, voice). It is deliberately generic: a trip, a meal and an event are the same shape with different values.
- `src/lib/`: plain TypeScript with no React in it.
  - `exif.ts` reads capture time and GPS from JPEGs.
  - `analyze.ts` measures each photo (difference hash, sharpness, brightness, colorfulness).
  - `curate.ts` groups lookalikes and picks the best shots.
  - `places.ts` names places offline, so naming works with no network and no AI. A short hand-picked list is built in; the full list (`placesData.ts`, about 29,000 places: every GeoNames place in India and every town of 15,000+ elsewhere, about 310 KB gzipped) is its own chunk and loads only when a photo has a location. Regenerate it with `npm run build:places`.
  - `moment.ts` makes a first guess at the kind from time and place, reads the place and time, and supplies the questions for each kind.
  - `story.ts` turns kept photos into chapters, then into shots, frames, slides and a hero.
  - `caption.ts` writes captions from the moment's fields only. It never invents a detail.
  - `render.ts` exports stills and records the reel.
  - `sample.ts` draws the sample sets.
- `server/ai/`: the app-wide AI, run by the same server that serves the app (a Vite plugin, for both `npm run dev` and `npm run preview`). The Anthropic key is read from `ANTHROPIC_API_KEY` in `.env.local` and never reaches the browser. Each AI feature is one route with a fixed prompt (`details.ts` uses Claude Sonnet 5.5), so the endpoint cannot be used for anything else; each visitor gets 60 AI requests an hour. To add a feature, add a route to `ROUTES` in `server/ai/index.ts` and call it from the browser with `callAI` in `src/ai/client.ts`.
- `src/ai/`: the browser side. `client.ts` asks whether AI is on and calls a route. `detailsGuess.ts` sends up to 16 small previews spread across the set (no location, no full-size photos) and the time span, and pre-fills the details screen, deciding by what most photos show and naming the type in its own words (Sightseeing, Beach day). Every answer stays editable and never overrides one the user gave. `places.ts` sends each stop's GPS point (rounded to about 10 m), the town the offline list found and up to three small previews per stop, picked scenery first (no faces, crisp, no near copies), and the AI names the stop more precisely from both ("Pangong Lake", "Fort Kochi"). A set with no GPS sends six scenery-first previews and is named only from something recognisable in them (a monument, a well-known view, a readable sign). This is the only route that receives a location. A typed place replaces the names, and if the call fails the offline names stand. Without a key the app works as before, with the on-device first guess.
- `src/screens/`: one file per screen.
- `src/brand.ts`: the app's name, in one place.

## Known limits

- Photos only. Video clips are counted and left out.
- Capture time and GPS are read from JPEG files. Other formats fall back to the file's date and no location.
- Place names stop at towns: a photo in the open countryside, far from any town in the list, is left unnamed and the app asks. Outside India, towns under 15,000 people are not listed.
- Without an AI key, the kind is a first guess from the clock and the map (several places or days: trip; a short stretch at a mealtime: meal; late and long: party; a few hours or more: event; else everyday). It is shown as a guess and changes in one tap. With AI on (a key on the server), the guess comes from the photos themselves.
- No face detection, so closed eyes are not caught.
- The reel records in real time and has no audio.
- Captions come from templates. The only AI in the app is the optional details guess.

## Credits

Place names come from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), via the `cities.json` and `all-the-cities` npm packages. The list is trimmed and re-encoded by `scripts/build-places.mjs`.
