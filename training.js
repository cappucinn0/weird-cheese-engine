(() => {
  class TrainingSession {
    constructor(game, model, engine, onUpdate = () => {}) {
      this.game = game; this.model = model; this.engine = engine; this.onUpdate = onUpdate;
      this.running = false; this.stopRequested = false; this.learnerColor = 'w';
      this.message = 'Ready when you are.'; this.currentReward = 0; this.lastResult = null;
    }
    stop() { this.stopRequested = true; this.message = 'Stopping after the current move…'; this.onUpdate(); }
    async run({ episodes = 10, training = true, milliseconds = 100, maxPlies = 200 } = {}) {
      if (this.running) throw new Error('A session is already running.');
      if (!Number.isInteger(episodes) || episodes < 1 || episodes > 10000 || ![1,5,10,25,50,100,250,500].includes(milliseconds) || !Number.isInteger(maxPlies) || maxPlies < 2 || maxPlies > 200) throw new Error('Invalid training settings.');
      this.running = true; this.stopRequested = false; this.lastResult = null;
      this.message = 'Loading Stockfish 18 at its minimum strength (1000 Elo requested)…'; this.onUpdate();
      let completed = 0;
      try {
        await this.engine.load();
        const initialEpisodes = this.model.episodes;
        for (let episode = 0; episode < episodes && !this.stopRequested; episode++) {
          this.learnerColor = (initialEpisodes + episode) % 2 ? 'b' : 'w';
          this.game.reset(); this.currentReward = 0; this.lastResult = null;
          await this.engine.newGame();
          const trajectory = [], repetitions = new Map([[this.game.positionKey(), 1]]);
          const recordPosition = () => { const key = this.game.positionKey(); repetitions.set(key, (repetitions.get(key) || 0) + 1); };
          const end = () => ChessLearning.terminal(this.game, this.learnerColor, repetitions, maxPlies);
          const stockfishMove = async () => {
            this.message = `Game ${episode + 1}/${episodes} · Stockfish ${this.engine.elo ?? 1320} is thinking…`; this.onUpdate();
            const move = await this.engine.bestMove(this.game, milliseconds);
            if (!this.game.move(move.from, move.to, move.promotion)) throw new Error('Could not apply Stockfish move.');
            recordPosition(); this.onUpdate();
          };
          if (this.learnerColor === 'b' && !this.stopRequested) await stockfishMove();
          let result = end();
          while (!result && !this.stopRequested) {
            this.message = `Game ${episode + 1}/${episodes} · Learner is choosing a move…`; this.onUpdate();
            // Yield to paint the board and let Stop respond between decisions.
            await new Promise(resolve => setTimeout(resolve, 0));
            if (this.stopRequested) break;
            const before = this.game.snapshot(), decision = this.model.choose(this.game, { greedy: !training });
            const move = decision.move;
            if (!this.game.move(move.from, move.to, move.promotion || 'q')) throw new Error('The learner selected an illegal move.');
            recordPosition(); this.onUpdate(); result = end();
            if (!result) { await stockfishMove(); result = end(); }
            const reward = ChessLearning.reward(before, this.game, this.learnerColor, result?.outcome);
            trajectory.push({ gradient: decision.gradient, reward }); this.currentReward += reward;
          }
          if (this.stopRequested) break; // Interrupted games never update the model or statistics.
          this.lastResult = { ...result, retained: Math.min(1, ChessLearning.material(this.game, this.learnerColor) / 39), color: this.learnerColor, reward: this.currentReward, training };
          if (training) this.model.learn(trajectory, this.lastResult);
          completed++;
          this.message = `${result.reason} · ${training ? 'Model updated' : 'Watch game finished; model unchanged'}.`; this.onUpdate();
          if (episode + 1 < episodes) await new Promise(resolve => setTimeout(resolve, 150));
        }
        if (this.stopRequested) this.message = `Stopped. ${completed} completed ${completed === 1 ? 'game' : 'games'} saved; unfinished game discarded.`;
        else if (training) this.message = `${completed} ${completed === 1 ? 'game' : 'games'} complete. Model saved in this browser.`;
        return { completed, stopped: this.stopRequested, result: this.lastResult };
      } catch (error) {
        this.message = error.message;
        throw error;
      } finally { this.running = false; this.onUpdate(); }
    }
  }
  globalThis.TrainingSession = TrainingSession;
})();
