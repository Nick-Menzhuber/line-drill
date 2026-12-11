# Line Drill

A small phone-friendly web app for memorizing lines.

You type in your own lines and the cue before each one, then learn and drill them:

- **Script formatting:** put `*asterisks*` around words the script has in italics, and
  `(parentheses)` around stage directions inside a line. The composer has **Italic** and
  **Direction** buttons for both.
- **Run lines:** read the scene as a script with your lines covered, or shown as first
  letters. Tap a line to uncover it. No scoring.
- **Drill:** see the line(s) before yours, say your line, check it, then grade it:
  **Missed**, **Close** (a few words off) or **Got it**. If you peeked at the first-letters
  hint, a "Got it" is recorded as a partial.
- **Blocking notes:** pencil a note onto any line (yours or anyone's) from the editor or
  from Run lines, with shorthand buttons (X, DS, SL, "on '…'"…). Shown in Run lines and drills,
  with toggles to hide them.
- **Points & rewards:** drilling earns points (more for clean lines, a little even for misses),
  with bonuses when lines and scenes go solid and for daily streaks. Set your own rewards for a
  points total, a scene going solid, or being off book.
- **Word by word:** in a drill, tap your line (or **Next word**) to uncover it one word at a
  time. Handy for long speeches; counts as a hint, like first letters.
- **Order:** in order, shuffled, or weakest first (missed, then close, then hinted).
- **Progress:** a line is *solid* after two clean runs in a row. Anything partial is
  *shaky*. Each scene shows its solid, shaky, missed and not-yet-drilled counts.

## Privacy: no script text in this repo

This repository holds **only the app's code**. Lines you enter are stored in your
browser's local storage on your own device and are never uploaded anywhere. Do not
commit script text or backup files to this repo. `.gitignore` excludes `*.json`
backups as a safety net.

Use **Settings → Export backup** now and then, and keep the file somewhere private.

## Using it on a phone

Open the hosted page, then add it to your Home Screen (Safari: Share → Add to Home Screen).
It then opens full screen and works offline. On iPhone, adding it to the Home Screen also
stops Safari from clearing the saved data after a stretch without use.

## Running locally

No build step. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Credits

Script text is set in [Courier Prime](https://quoteunquoteapps.com/courierprime/), © The Courier Prime
Project Authors, used under the SIL Open Font License 1.1 (see `fonts/OFL-CourierPrime.txt`).
Blocking notes use [Caveat](https://github.com/googlefonts/caveat), © The Caveat Project Authors,
also under the SIL OFL 1.1 (see `fonts/OFL-Caveat.txt`).
Switch to a plain sans-serif font in Settings → Font → Clean.

## Ideas for later

- Sentence-by-sentence drilling for long speeches
- "Run the scene": text-to-speech reads the other characters' lines and pauses for yours
- Speak-your-line checking with speech recognition
