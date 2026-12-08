# Weird Cheese

A chessboard and a small reinforcement-learning model with **64 learned weights**, positional heuristics, and tactical search, playing against **Stockfish at its minimum 1320 Elo target**. A 1000 Elo opponent was requested, but this build does not support that value. Training, inference, and model storage all run in your browser. Manual two-player play is available.

## Run the board

In VS Code, choose **Terminal → Run Task → Chess: Start local server**, then open **http://localhost:8000**.

Or, from this directory on macOS:

```sh
/usr/bin/ruby scripts/serve.rb
```

The server uses WEBrick, included with macOS's system Ruby. On machines with Python 3 installed, this also works:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

VS Code's Live Server extension is another option. Training requires HTTP because browsers restrict local-file Web Workers and WASM loading. Opening [index.html](./index.html) directly still supports manual play, with a clear message if you try to train.

No npm install or build is required. The Stockfish JavaScript and WASM are included locally. Optional Google Fonts fall back to system fonts offline.

## Train

1. In **The Learning Lab**, select a game count and Stockfish thinking time (1, 5, 10, 25, 50, 100, 250, or 500 ms per move).
2. Click **Start training**. Training begins on a fresh board. The learner and Stockfish move automatically, alternating colors between games.
3. Watch retained material, reward, outcomes, and move history. The policy updates after each completed game.
4. **Stop** finishes the pending opponent move, then stops. Unfinished games do not update weights or completed-game statistics. Starting again continues the saved model on a fresh board.
5. **Watch model vs Stockfish** runs a single game using the model's highest-scored moves without learning or changing its saved statistics.
6. **Save model** downloads a JSON checkpoint; **Load model** restores one. Progress also saves automatically in local storage when available. Keep an exported checkpoint if you change browser, port, or host, or clear browser storage.

The model starts untrained. A few games establish that the system works; they do not establish playing strength or reliable improvement. Training runs while this page remains open. Browser storage is separate for each origin, including `localhost` versus `127.0.0.1`.

The **Reward over games** chart below the board plots games played against each game's total (undiscounted) reward. It updates after completed training games and shows the latest 100 saved rewards, using the actual game numbers. Hover, tap, or focus a point to inspect it, or open **View reward data** for the table. The chart restores from browser storage and loaded checkpoints; watch games and interrupted games do not add points. Reward history cleared by a rule-version upgrade cannot be reconstructed, so the chart starts with the next saved game.

## Reward and learning

The model is a **64-feature linear softmax policy** trained with episodic REINFORCE. There are exactly 64 trainable scalar coefficients; this is still a small linear model, not a deep neural network. All coefficients start at zero for a new model. Stockfish supplies opponent moves, not training labels or evaluation scores.

The original 25 feature names are retained for checkpoint compatibility. The 39 new inputs measure material balance, positional improvement, game phase, both sides' legal mobility, threatened and undefended material, hanging queens, destination attackers and defenders, pawn/knight/bishop centralization, rook activity, early queen activity, king pawn shields and attacked neighboring squares, endgame king activity, passed-pawn progress, isolated pawns, repetition, and undeveloped minor pieces. Features are evaluated after each candidate move. Geometric attack/defense features are supplemented by legal-move tactical search, which respects pins and checks.

The previous absolute capture priority and opening, rook, return-to-start, and repetition bans have been removed. Every legal move is considered, including rook moves and necessary retreats. Central pawns and first minor development receive small bonuses; they cannot force a queen sacrifice or override mate. Captures are valued by the resulting material balance after possible recaptures rather than by comparing the victim with the capturing piece alone.

Training reward spans the learner's move and Stockfish's actual reply:

```text
reward = +20 for checkmate, or −20 for being checkmated
         + 0.50 × change in own material minus opposing material
         + change in positional value
         + 0.08 for an original bishop/knight's first development
         + 0.04 for an original d/e pawn's first development
         + 0.08 for castling
         + 0.03 for escaping an attack and staying safe after the reply
         − 0.03 for a repeated position or previously played own move
```

Piece values are pawn 1, knight/bishop 3, rook 5, and queen 9. A free queen adds +4.50 before other terms; an equal trade has zero material reward. Promotion earns only the increase over the pawn's value. En passant counts as a pawn capture. Original identities track development through captures, castling, and promotion, so shuffling or promoting cannot earn another first-development bonus.

Positional scoring uses small, piece-specific centralization bonuses, rook activity on open/semi-open files and the seventh rank, pawn structure, passed-pawn advancement, and king safety. Knights and bishops receive more center preference than queens. Game phase is computed from remaining non-pawn material: sheltered kings and pawn shields matter earlier, while active central kings matter more in endgames. There is no blanket penalty for moving the king. Only the **change** in positional value earns reward, so holding a central queen does not repeatedly pay a center bonus. Repetition is permitted and mildly discouraged; it can still save a losing game.

Edit `REWARDS`, `positionalValue`, and `SEARCH` in [learning.js](./learning.js) to tune these terms.

## Tactical foresight

Each candidate is tested against every legal opponent reply. At each resulting position, a bounded **quiescence search** continues captures, all promotions, and legal evasions when in check. It defaults to four extra plies and a 48-node budget per opponent reply, with alpha-beta pruning. It evaluates net material and positional value when the exchange settles or a limit is reached; mates and immediate draws are handled separately. This catches more recapture sequences than stopping immediately after one opponent move, although longer tactics can still exceed the search horizon.

Immediate mating moves are preferred. Otherwise, a tactical margin excludes candidates more than 0.75 evaluation units below the best preview (roughly 1.5 pawns before positional terms). Within that margin, tactical evaluation contributes a fixed score alongside the model's learned score. Training samples from this distribution; watch mode chooses its highest-scoring move. Unlike the removed style rules, this margin does not categorically ban any piece, retreat, repetition, or opening choice. Some forced positions can still leave just one sensible move.

The displayed game rewards and training updates use **the actual game**, not simulated branches. Previews preserve the live board, undo stack, weights, statistics, and reward chart. The opponent thinking-time control applies to Stockfish only; the learner's search takes additional time.

Discount factor is 0.97 and learning rate is 0.025. Discounted returns use a running baseline per decision index; policy gradients and weights are bounded for stability. Training ends on checkmate, stalemate, insufficient material, threefold repetition, the fifty-move rule, or 200 plies (100 full moves). Claimable draws are taken automatically. Move-limit endings are reported separately from draws. Strength and improvement have not been benchmarked; more features do not guarantee stronger chess.

## Model storage and upgrades

The 64 numeric weight values have a Float64 payload of **512 bytes**. A fresh checkpoint measures **1,805 UTF-8 bytes** in browser storage, or **2,556 bytes** in the formatted JSON downloaded by Save model. The checkpoint includes readable feature names, coefficients, running return baselines, RNG state, game counters, and up to 100 recent game results. JSON size grows with training and the number of recorded games. These figures exclude the separate Stockfish worker/WASM, chess application code, and JavaScript object overhead.

Before this upgrade, the 25 numeric weights had a 200-byte payload and the fresh checkpoint measured 787 UTF-8 bytes. Reward version 6 checkpoints have 64 features. Versions 1–5 preserve their existing coefficient prefixes (18, 21, 23, 25, or 25 entries), append zero coefficients up to 64, and preserve completed-game counts. Baselines and recent rewards reset because the new reward scale is different. The next completed game starts the new reward chart without resetting its overall game number.

## Stockfish

The opponent is the unmodified single-threaded **Stockfish 18 Lite WASM**, from `stockfish@18.0.8`. It runs in a separate Web Worker. The requested opponent rating is **1000 Elo**. This bundled build advertises an Elo range of **1320–3190**, so the client clamps the request to its supported minimum before sending:

```text
setoption name UCI_LimitStrength value true
setoption name UCI_Elo value 1320
```

The interface labels the actual **1320 minimum** and explains why 1000 cannot be used directly. Checkpoints record both `requestedElo: 1000` and `elo: 1320`. Default thinking time is 100 ms per move. This is a configured target, not a measured rating; actual strength depends on thinking time and the smaller lite network. See the [official strength-setting explanation](https://official-stockfish.github.io/docs/stockfish-wiki/Stockfish-FAQ.html#how-do-skill-level-and-uci_elo-work).

License, exact source, and build instructions are linked in [the vendor notes](./vendor/stockfish/README.md). Stockfish is GPL v3; the full license is included in [COPYING.txt](./vendor/stockfish/COPYING.txt).

## Manual play

Click or drag a piece; legal destinations are highlighted. You control both sides when training is stopped. Undo, flip, reset, castling, en passant, promotion, check, checkmate, and stalemate are supported. Arrow keys navigate, Enter/Space select, and Escape deselects. Additional draw adjudication described above applies to training games.

## Tests

With the local server running, open:

- **http://localhost:8000/tests/** — rules, rewards, policy updates, checkpoint validation, and stop/failure handling.
- **http://localhost:8000/tests/?stockfish=1** — also loads real Stockfish, runs two short training games on alternating sides, verifies learned weights, and verifies watch mode does not update the model.

Tests include initial-position perft counts of 20, 400, and 8,902, legal moves, castling, en passant, all promotions, draw termination, 64 finite features and gradients, phase-dependent king activity, incremental positional rewards, safe retreats and unrestricted rook moves, repetition penalties, queen-loss regressions, quiescence recaptures, checkpoint upgrades, and real Stockfish training/watch games.

## Project

- [chess.js](./chess.js): shared game rules, FEN, undo, and repetition keys.
- [learning.js](./learning.js): trainable policy, features, rewards, and checkpoints.
- [stockfish-client.js](./stockfish-client.js): UCI worker initialization, strength settings, and opponent moves.
- [training.js](./training.js): alternating-color episodes, credit assignment, stop handling, and evaluation mode.
- [app.js](./app.js): board interaction, training controls, persistence, and checkpoint import/export.
- [reward-chart.js](./reward-chart.js): responsive reward plot, point inspection, and accessible data table.
- [index.html](./index.html) and [styles.css](./styles.css): interface.
- [scripts/serve.rb](./scripts/serve.rb): loopback-only static server with WASM MIME support.
- [tests/](./tests/): browser test harness with real-engine integration checks.
