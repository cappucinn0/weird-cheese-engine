# Stockfish browser opponent

These files are unmodified from the `stockfish` npm package, version **18.0.8**, maintained by Nathan Rugg/Chess.com:

- `stockfish-18-lite-single.js`
- `stockfish-18-lite-single.wasm`
- `COPYING.txt` (GNU GPL v3)

Package: <https://www.npmjs.com/package/stockfish/v/18.0.8>

Exact corresponding source and build instructions: <https://github.com/nmrugg/stockfish.js/tree/v18.0.8>

Download corresponding source: <https://github.com/nmrugg/stockfish.js/archive/refs/tags/v18.0.8.tar.gz>

Upstream Stockfish: <https://github.com/official-stockfish/Stockfish>

Downloaded from `https://unpkg.com/stockfish@18.0.8/bin/` and `https://unpkg.com/stockfish@18.0.8/Copying.txt`.

Verified SHA-256 checksums:

```text
5243fd9b276cab7dfe3ad1d43ab9ead73568fac76468c614242977a210c4a391  stockfish-18-lite-single.js
a8fbc05ec6920b56d7485826dcb02c5ffd2826bcbf751cf973046f237a9096f1  stockfish-18-lite-single.wasm
```

The single-threaded lite build runs in a separate Web Worker without cross-origin isolation headers. Its smaller network is weaker than full Stockfish. The application communicates using UCI strings. A 1000 Elo opponent was requested, but this build advertises a minimum of 1320, so the client sets `UCI_LimitStrength = true` and `UCI_Elo = 1320`. The interface and checkpoints identify the actual setting; no out-of-range 1000 Elo command is sent. This is a target setting, not a measured rating under these training conditions.
