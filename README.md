# Line Drill

A small phone-friendly web app for memorizing lines.

You type in your own lines and the cue before each one, then drill them:

- **Cue mode:** see the line(s) before yours, say your line, tap to check, and mark *Got it* or *Missed it*.
- **First letters:** a hint that shows only the first letter of each word ("Not a wink" → "N a w").
- **Order:** in order, shuffled, or weakest first (lines you missed last time come up first).
- **Progress:** each scene shows how many of your lines are solid (two clean runs in a row).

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
Project Authors, used under the SIL Open Font License 1.1 (see `fonts/OFL.txt`).
Switch to a plain sans-serif font in Settings → Font → Clean.

## Ideas for later

- Sentence-by-sentence drilling for long speeches
- "Run the scene": text-to-speech reads the other characters' lines and pauses for yours
- Speak-your-line checking with speech recognition
