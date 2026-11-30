# Acoustic piano regression fixtures

Unmodified MP3 recordings from the Salamander Grand Piano V3 by **Alexander Holm**, distributed by Tone.js:

- https://tonejs.github.io/audio/salamander/
- https://github.com/Tonejs/audio/tree/master/salamander
- Original: https://github.com/sfzinstruments/SalamanderGrandPiano
- License: **Creative Commons Attribution 3.0 Unported**. Full text in `LICENSE`.

The recordings are test fixtures only, outside `public/` and the production bundle. Tests decode them locally, combine/attenuate/resample excerpts, and add deterministic noise to reproduce overlaps, repeated notes, detuning and room-like delayed tails. These transformations are generated in memory; the checked-in MP3 files are unchanged. No endorsement is implied.
