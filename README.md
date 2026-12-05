# 🎹 Pianoing

Learn piano in your browser, no piano needed. Play an 88-key piano (52 white, 36 black keys) with your laptop keyboard, mouse or touchscreen, and follow simple lessons.

## Run locally

```bash
python3 -m http.server 8000
```

Open http://localhost:8000 (a web server is needed so the piano samples can load).

## Keyboard mapping

- White keys: `A S D F G H J K L ; '`
- Black keys: `W E T Y U O P`
- `Z` / `X` or `←` / `→` shift the playable window by an octave.
- Hold several keys for chords.

## Turn a song into piano music

Upload an audio file you own or have permission to use. Pianoing transcribes the whole song (up to 6 minutes) or a section you choose into notes in your browser using Spotify's [Basic Pitch](https://github.com/spotify/basic-pitch) model (Apache-2.0), then turns them into a lesson you can listen to and play along with. Nothing is uploaded to a server. It works best on solo instruments and simple melodies.

The bundled library in `vendor/` and the model in `model/` come from `@spotify/basic-pitch` 1.0.1.

## Credits

Piano samples: [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, licensed CC-BY 3.0.
