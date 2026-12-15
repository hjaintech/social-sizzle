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

## How it is built

- `src/types.ts`: the data model. The central type is `Moment` (kind, name, places, time span, who, highlight, voice). It is deliberately generic: a trip, a meal and an event are the same shape with different values.
- `src/lib/`: plain TypeScript with no React in it.
  - `exif.ts` reads capture time and GPS from JPEGs.
  - `analyze.ts` measures each photo (difference hash, sharpness, brightness, colorfulness).
  - `curate.ts` groups lookalikes and picks the best shots.
  - `places.ts` names places from a small built-in list, so no location leaves the device.
  - `moment.ts` detects the kind, place and time, and supplies the questions for each kind.
  - `story.ts` turns kept photos into chapters, then into shots, frames, slides and a hero.
  - `caption.ts` writes captions from the moment's fields only. It never invents a detail.
  - `render.ts` exports stills and records the reel.
  - `sample.ts` draws the sample sets.
- `src/screens/`: one file per screen.
- `src/brand.ts`: the app's name, in one place.

## Known limits

- Photos only. Video clips are counted and left out.
- Capture time and GPS are read from JPEG files. Other formats fall back to the file's date and no location.
- The place list is short (about 90 places). Anywhere it cannot name, the app asks.
- Only a trip is detected automatically. A meal and an event look the same to a clock and a compass, so the app asks which it is.
- No face detection, so closed eyes are not caught.
- The reel records in real time and has no audio.
- Captions come from templates. There is no AI model in the loop.
