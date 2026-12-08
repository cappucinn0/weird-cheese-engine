(() => {
  const engineUrl = new URL('vendor/stockfish/stockfish-18-lite-single.js', document.currentScript.src);
  class StockfishClient {
    constructor() { this.worker = null; this.pending = null; this.ready = false; this.name = ''; this.requestedElo = 1000; this.elo = null; this.minimumElo = null; this.maximumElo = null; this.options = []; }
    fail(error) {
      const pending = this.pending;
      this.pending = null;
      if (pending) { clearTimeout(pending.timer); pending.reject(error); }
      this.worker?.terminate(); this.worker = null; this.ready = false;
    }
    command(commands, until, timeout = 15000) {
      if (!this.worker) return Promise.reject(new Error('Stockfish is not loaded.'));
      if (this.pending) return Promise.reject(new Error('Stockfish is already processing a command.'));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => this.fail(new Error('Stockfish timed out. Try starting training again.')), timeout);
        this.pending = { until, resolve, reject, timer };
        for (const command of commands) this.worker.postMessage(command);
      });
    }
    async load() {
      if (this.ready) return;
      if (location.protocol === 'file:') throw new Error('Training needs a local web server. Run the “Chess: Start local server” VS Code task, then open http://localhost:8000.');
      this.worker = new Worker(engineUrl);
      this.options = [];
      this.worker.onerror = () => this.fail(new Error('Could not load Stockfish. Check that its JavaScript and WASM files are served locally.'));
      this.worker.onmessage = event => {
        for (const line of String(event.data).split('\n')) {
          if (line.startsWith('id name ')) this.name = line.slice(8);
          if (line.startsWith('option ')) this.options.push(line);
          if (this.pending?.until(line)) {
            const pending = this.pending; this.pending = null; clearTimeout(pending.timer); pending.resolve(line);
          }
        }
      };
      try {
        await this.command(['uci'], line => line === 'uciok', 30000);
        const eloOption = this.options.find(line => line.startsWith('option name UCI_Elo '));
        const minimum = Number(eloOption?.match(/ min (\d+)/)?.[1]), maximum = Number(eloOption?.match(/ max (\d+)/)?.[1]);
        if (!this.options.some(line => line.startsWith('option name UCI_LimitStrength ')) || !Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum > maximum) throw new Error('This Stockfish build does not advertise a valid Elo strength range.');
        // Never send an out-of-range UCI value or present it as the actual rating.
        const elo = Math.max(minimum, Math.min(maximum, this.requestedElo));
        await this.command(['setoption name UCI_LimitStrength value true', `setoption name UCI_Elo value ${elo}`, 'isready'], line => line === 'readyok');
        this.minimumElo = minimum; this.maximumElo = maximum;
        this.elo = elo; this.ready = true;
      } catch (error) { this.fail(error); throw error; }
    }
    async newGame() { await this.command(['ucinewgame', 'isready'], line => line === 'readyok'); }
    async bestMove(game, milliseconds = 100) {
      if (!this.ready) throw new Error('Stockfish is not ready.');
      const square = index => 'abcdefgh'[index % 8] + (8 - Math.floor(index / 8));
      const moves = game.history.map(move => square(move.from) + square(move.to) + (move.promotion || '')).join(' ');
      const response = await this.command(['position startpos' + (moves ? ' moves ' + moves : ''), `go movetime ${milliseconds}`], line => line.startsWith('bestmove '));
      const uci = response.split(/\s+/)[1];
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('Stockfish did not return a playable move.');
      const index = text => (8 - Number(text[1])) * 8 + 'abcdefgh'.indexOf(text[0]);
      const move = { from: index(uci.slice(0, 2)), to: index(uci.slice(2, 4)), promotion: uci[4] || 'q' };
      if (!game.legalMoves(move.from).some(candidate => candidate.to === move.to)) throw new Error('Stockfish and the board disagree about this position. Training stopped.');
      return move;
    }
    close() { this.fail(new Error('Stockfish was closed.')); }
  }
  globalThis.StockfishClient = StockfishClient;
})();
