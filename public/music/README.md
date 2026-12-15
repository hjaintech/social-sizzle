# Music library

45-second excerpts of 53 tracks by Kevin MacLeod (incompetech.com), licensed
under Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/).
The licence allows commercial use, cutting and sharing, as long as the credit
goes with the work. The app adds the credit line to the caption (reels) or the
last frame (stories):

    Music: "Title" by Kevin MacLeod (incompetech.com), CC BY 4.0, excerpt

Changes made: each file is an excerpt of the original, starting where its
intro has built up, with a short fade in and a 3 second fade out, re-encoded
to 112 kbps MP3 (Dhaka also raised 6 dB, it is a quiet recording). Start points
are in src/lib/library.ts (`from`).

Source files: Kevin MacLeod's original MP3s (ISRC tags USUAN...), taken from a
public mirror of his catalogue on GitHub, since incompetech.com was not
reachable from the build environment. Titles, albums and the CC BY 4.0
licence match incompetech.com.

Mood tags (kinds, moods) were set by hand. Energy was measured from each
excerpt (loudness, busyness, brightness) by scripts/music/cut.py and
written to src/lib/library.ts by scripts/music/gen.py.
