(() => {
  const game = new ChessGame();
  let model = new ChessLearning.ReinforcementModel();
  let rewardRulesUpdated = false;
  try {
    const savedModel = JSON.parse(localStorage.getItem('weird-cheese-model'));
    if (savedModel) { model = ChessLearning.ReinforcementModel.load(savedModel); rewardRulesUpdated = savedModel.rewardVersion !== ChessLearning.REWARD_VERSION; }
  } catch { /* Invalid or unavailable storage starts a fresh model. */ }
  let automationView = false, modelStorageAvailable = true;
  const engine = new StockfishClient();
  const trainer = new TrainingSession(game, model, engine, () => { render(); renderTraining(); });
  trainer.message = model.episodes ? `Loaded ${model.episodes} completed ${model.episodes === 1 ? 'game' : 'games'} from this browser.` : 'Ready when you are. The model starts untrained.';
  if (rewardRulesUpdated) trainer.message = 'New reward rules loaded. Kept your learned weights; reset reward history.';
  const $ = id => document.getElementById(id);
  const rewardChart = new RewardChart($('reward-chart'));
  const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const colors = { w: 'White', b: 'Black' };
  const symbols = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const paths = {
    p: '<circle cx="22.5" cy="12" r="5.5"/><path d="M19 17c-1 4-1 7-4 12h15c-3-5-3-8-4-12z"/><path d="M14 29h17l2 6H12z"/><path d="M12 35h21v4H12z"/>',
    r: '<path d="M11 7h6v5h4V7h4v5h4V7h6v12l-5 4 1 11H14l1-11-4-4z"/><path d="M12 34h21v5H12zM15 19h15M16 24h13"/>',
    n: '<path d="M12 34c0-8 5-12 11-16l-5-1-6 5-5-5 8-10 1-5 7 4c10 1 13 13 10 28z"/><path d="M12 34h22v5H12zM22 10l-4 4M27 14c5 5 5 11 3 16"/><circle cx="17" cy="12" r="1" fill="currentColor" stroke="none"/>',
    b: '<path d="M22.5 4c-3 4-9 7-9 13 0 4 4 6 9 6s9-2 9-6c0-6-6-9-9-13z"/><path d="m23 10-4 7M18 23l-3 10h15l-3-10M12 34h21v5H12zM17 27h11"/>',
    q: '<path d="m10 13 5 17h15l5-17-9 8-3.5-12-4 12z"/><path d="M15 30h15l3 5H12zM12 35h21v4H12z"/><circle cx="9" cy="11" r="2.5"/><circle cx="22.5" cy="7" r="2.5"/><circle cx="36" cy="11" r="2.5"/>',
    k: '<path d="M22.5 3v10M18 7h9M17 25c-3-4-7-6-6-11 1-5 8-5 11.5 0C26 9 33 9 34 14c1 5-3 7-6 11z"/><path d="M17 25h11l2 8H15zM12 34h21v5H12zM16 29h13"/>'
  };
  let selected = null, flipped = false, pendingPromotion = null, dragFrom = null;
  const svg = piece => `<svg viewBox="0 0 45 45" aria-hidden="true" fill="${piece[0] === 'w' ? '#fbfaee' : '#29372d'}" stroke="${piece[0] === 'w' ? '#3b4934' : '#111d16'}" color="${piece[0] === 'w' ? '#3b4934' : '#c4d1b4'}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths[piece[1]]}</svg>`;
  const squareName = index => 'abcdefgh'[index % 8] + (8 - Math.floor(index / 8));

  try {
    const saved = JSON.parse(localStorage.getItem('weird-cheese-game'));
    if (saved && Array.isArray(saved.moves)) {
      for (const move of saved.moves) {
        if (!move || !Number.isInteger(move.from) || !Number.isInteger(move.to) || !game.move(move.from, move.to, move.promotion || 'q')) { game.reset(); break; }
      }
      flipped = Boolean(saved.flipped);
    }
  } catch { /* Storage is optional, including when opened as a local file. */ }

  function save() {
    try { localStorage.setItem('weird-cheese-game', JSON.stringify({ moves: game.history.map(({ from, to, promotion }) => ({ from, to, promotion })), flipped })); } catch { /* Play remains available without storage. */ }
  }

  function renderBoard() {
    const legal = selected === null ? [] : game.legalMoves(selected).map(move => move.to);
    const checkedKing = game.inCheck() ? game.board.indexOf(game.turn + 'k') : -1;
    $('board').replaceChildren();
    for (let display = 0; display < 64; display++) {
      const index = flipped ? 63 - display : display, row = Math.floor(index / 8), col = index % 8, piece = game.board[index];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'square' + ((row + col) % 2 ? ' dark' : '') + (selected === index ? ' selected' : '') + (legal.includes(index) ? ' legal' : '') + (game.lastMove && [game.lastMove.from, game.lastMove.to].includes(index) ? ' last-move' : '') + (checkedKing === index ? ' in-check' : '');
      button.dataset.index = index;
      button.dataset.square = squareName(index);
      button.setAttribute('aria-label', `${squareName(index)}${piece ? ', ' + colors[piece[0]] + ' ' + names[piece[1]] : ', empty'}${legal.includes(index) ? ', legal destination' : ''}`);
      button.setAttribute('aria-pressed', selected === index ? 'true' : 'false');
      if (piece) {
        const span = document.createElement('span');
        span.className = 'piece';
        span.draggable = !trainer.running && piece[0] === game.turn;
        span.innerHTML = svg(piece);
        button.append(span);
      }
      if (display % 8 === 0) button.insertAdjacentHTML('beforeend', `<span class="coordinate rank" aria-hidden="true">${8 - row}</span>`);
      if (display >= 56) button.insertAdjacentHTML('beforeend', `<span class="coordinate file" aria-hidden="true">${'abcdefgh'[col]}</span>`);
      $('board').append(button);
    }
  }

  function renderInfo() {
    const status = game.status(), turn = colors[game.turn], ended = ['checkmate', 'stalemate'].includes(status);
    $('turn-title').textContent = status === 'checkmate' ? `${colors[game.turn === 'w' ? 'b' : 'w']} wins!` : status === 'stalemate' ? 'A draw. Well played.' : `${turn} to move`;
    $('turn-piece').textContent = game.turn === 'w' ? '♔' : '♚';
    $('turn-description').textContent = status === 'checkmate' ? 'Checkmate. Start a new game or undo a move.' : status === 'stalemate' ? 'Stalemate. There are no legal moves.' : status === 'check' ? `${turn} is in check. Protect your king.` : game.history.length ? 'The board is yours. Find your next move.' : 'A fresh board. Make the first move.';
    for (const [position, color] of [['top', flipped ? 'w' : 'b'], ['bottom', flipped ? 'b' : 'w']]) {
      $(position + '-player').textContent = colors[color] + (automationView ? (color === trainer.learnerColor ? ' · Learner' : ' · Stockfish 1320') : '');
      const avatar = $(position + '-player').closest('.player-strip').querySelector('.player-avatar');
      avatar.className = 'player-avatar ' + (color === 'w' ? 'white-avatar' : 'black-avatar');
      avatar.textContent = color === 'w' ? '♔' : '♚';
      $(position + '-label').textContent = ended ? 'Game over' : color === game.turn ? 'To move' : 'Waiting';
      $(position + '-label').classList.toggle('active', !ended && color === game.turn);
      $(position + '-captured').textContent = game.history.filter(move => move.color === color && move.captured).map(move => symbols[move.captured[1]]).join(' ');
      $(position + '-captured').setAttribute('aria-label', `Pieces captured by ${colors[color]}: ` + (game.history.filter(move => move.color === color && move.captured).map(move => names[move.captured[1]]).join(', ') || 'none'));
    }
    $('undo').disabled = trainer.running || !game.history.length;
    $('new-game').disabled = trainer.running;
    $('mode-label').textContent = trainer.running ? 'Learning live' : automationView ? 'Training board' : 'Local play';
    $('play-mode').textContent = automationView ? 'MODEL VS STOCKFISH' : 'PASS & PLAY';
    $('players-label').textContent = automationView ? '1320 minimum' : '2 players';
    $('local-note-text').textContent = automationView ? 'The learner plays both colors over alternating games.' : 'You control both sides. No opponent, no timer.';
    $('board-tip-text').textContent = trainer.running ? 'The model is playing. Use Stop to return to manual play.' : 'Click a piece, then a square. Or drag it into place.';
    if (automationView && trainer.lastResult && !trainer.running) $('turn-description').textContent = trainer.lastResult.reason + (trainer.lastResult.training ? '. Model updated.' : '. Watch game; model unchanged.');
    const count = game.history.length;
    $('move-count').textContent = `${count} ${count === 1 ? 'move' : 'moves'}`;
    if (!count) $('history').innerHTML = '<div class="history-empty"><span aria-hidden="true">♙</span><p>Every game starts somewhere.</p><span>Your moves will appear here.</span></div>';
    else {
      $('history').replaceChildren();
      for (let i = 0; i < count; i += 2) {
        const row = document.createElement('div');
        row.className = 'history-row';
        row.innerHTML = `<span>${i / 2 + 1}.</span><span class="${i === count - 1 ? 'latest' : ''}">${game.history[i].notation}</span><span class="${i + 1 === count - 1 ? 'latest' : ''}">${game.history[i + 1]?.notation || '—'}</span>`;
        $('history').append(row);
      }
      $('history').scrollTop = $('history').scrollHeight;
    }
  }
  function render() { renderBoard(); renderInfo(); save(); }

  function saveModel() {
    try { localStorage.setItem('weird-cheese-model', JSON.stringify(model.export())); modelStorageAvailable = true; }
    catch { modelStorageAvailable = false; }
  }
  function renderTraining() {
    rewardChart.update(model.recent);
    $('model-size').textContent = `${model.weights.length} learned weights · ${model.weights.length * 8} bytes of numeric weight values`;
    $('training-games').textContent = model.episodes;
    const retained = trainer.running ? ChessLearning.material(game, trainer.learnerColor) / 39 : trainer.lastResult?.retained ?? model.recent.at(-1)?.retained;
    const reward = trainer.running ? trainer.currentReward : trainer.lastResult?.reward ?? model.recent.at(-1)?.reward;
    $('training-retained').textContent = retained === undefined ? '—' : Math.round(Math.min(1, retained) * 100) + '%';
    $('training-reward').textContent = reward === undefined ? '—' : (reward >= 0 ? '+' : '') + reward.toFixed(2);
    $('training-results').textContent = `${model.stats.win} wins · ${model.stats.loss} losses · ${model.stats.draw} draws · ${model.stats.truncated} move limits`;
    for (const id of ['train-start','watch-model','training-episodes','training-time','import-model','load-model']) $(id).disabled = trainer.running;
    $('train-stop').disabled = !trainer.running || trainer.stopRequested;
    $('training-status').textContent = trainer.message;
    saveModel();
    if (!modelStorageAvailable) $('training-status').textContent += ' Browser saving is unavailable. Use Save model to keep your progress.';
  }
  async function startTraining(training) {
    const episodes = training ? Number($('training-episodes').value) : 1;
    if (!Number.isInteger(episodes) || episodes < 1 || episodes > 10000) { $('training-status').textContent = 'Choose a whole number of games between 1 and 10,000.'; $('training-episodes').focus(); return; }
    automationView = true; selected = null;
    try { await trainer.run({ episodes, training, milliseconds: Number($('training-time').value) }); }
    catch (error) { $('training-status').textContent = error.message; }
  }

  function movePiece(from, to) {
    if (trainer.running) return false;
    if (!game.legalMoves(from).some(move => move.to === to)) return false;
    if (game.board[from][1] === 'p' && (to < 8 || to >= 56)) {
      pendingPromotion = { from, to };
      $('promotion-options').replaceChildren();
      for (const type of ['q','r','b','n']) {
        const button = document.createElement('button');
        button.className = 'promotion-choice';
        button.setAttribute('aria-label', `Promote to ${names[type]}`);
        button.innerHTML = svg(game.turn + type);
        button.addEventListener('click', () => {
          game.move(from, to, type); pendingPromotion = null; selected = null;
          $('promotion-dialog').close(); render(); focusSquare(to);
        });
        $('promotion-options').append(button);
      }
      $('promotion-dialog').showModal();
      return true;
    }
    game.move(from, to); selected = null; render(); focusSquare(to); return true;
  }
  function focusSquare(index) { $('board').querySelector(`[data-index="${index}"]`)?.focus({ preventScroll: true }); }
  $('board').addEventListener('click', event => {
    if (trainer.running) return;
    automationView = false;
    const square = event.target.closest('.square');
    if (!square) return;
    const index = Number(square.dataset.index);
    if (selected !== null && movePiece(selected, index)) return;
    selected = selected !== index && game.board[index]?.[0] === game.turn ? index : null;
    renderBoard(); focusSquare(index);
  });
  $('board').addEventListener('dragstart', event => {
    if (trainer.running) { event.preventDefault(); return; }
    automationView = false;
    const square = event.target.closest('.square');
    if (!square || game.board[Number(square.dataset.index)]?.[0] !== game.turn) { event.preventDefault(); return; }
    dragFrom = Number(square.dataset.index); selected = dragFrom;
    event.dataTransfer.setData('text/plain', String(dragFrom));
    event.dataTransfer.effectAllowed = 'move';
    // Keep the dragged DOM node in place until the browser finishes the drag.
    const legal = game.legalMoves(dragFrom).map(move => move.to);
    for (const tile of $('board').children) {
      tile.classList.toggle('selected', Number(tile.dataset.index) === dragFrom);
      tile.classList.toggle('legal', legal.includes(Number(tile.dataset.index)));
    }
  });
  $('board').addEventListener('dragover', event => {
    if (dragFrom === null) return;
    const square = event.target.closest('.square');
    if (square?.classList.contains('legal')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; square.classList.add('drag-over'); }
  });
  $('board').addEventListener('dragleave', event => event.target.closest('.square')?.classList.remove('drag-over'));
  $('board').addEventListener('drop', event => {
    event.preventDefault();
    const square = event.target.closest('.square'), from = dragFrom;
    dragFrom = null;
    if (square && from !== null) movePiece(from, Number(square.dataset.index));
    renderBoard();
  });
  $('board').addEventListener('dragend', () => { dragFrom = null; renderBoard(); });
  $('board').addEventListener('keydown', event => {
    const square = event.target.closest('.square');
    if (!square) return;
    const direction = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (direction) {
      event.preventDefault();
      const display = [...$('board').children].indexOf(square), next = display + direction;
      if (next >= 0 && next < 64 && (Math.abs(direction) === 8 || Math.floor(next / 8) === Math.floor(display / 8))) $('board').children[next].focus();
    }
    if (event.key === 'Escape') { selected = null; renderBoard(); focusSquare(Number(square.dataset.index)); }
  });
  $('undo').addEventListener('click', () => { if (trainer.running) return; automationView = false; game.undo(); selected = null; render(); });
  $('flip').addEventListener('click', () => { flipped = !flipped; render(); });
  $('new-game').addEventListener('click', () => { if (trainer.running) return; if (game.history.length) $('reset-dialog').showModal(); else { automationView = false; selected = null; game.reset(); render(); } });
  $('cancel-reset').addEventListener('click', () => $('reset-dialog').close());
  $('confirm-reset').addEventListener('click', () => { if (trainer.running) return; automationView = false; game.reset(); selected = null; $('reset-dialog').close(); render(); });
  $('cancel-promotion').addEventListener('click', () => $('promotion-dialog').close());
  $('promotion-dialog').addEventListener('close', () => { if (pendingPromotion) { pendingPromotion = null; renderBoard(); } });
  $('train-start').addEventListener('click', () => startTraining(true));
  $('watch-model').addEventListener('click', () => startTraining(false));
  $('train-stop').addEventListener('click', () => trainer.stop());
  $('export-model').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(model.export(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `weird-cheese-model-${model.episodes}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('load-model').addEventListener('click', () => $('import-model').click());
  $('import-model').addEventListener('change', async event => {
    if (trainer.running) return;
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 1000000) throw new Error('Model files must be smaller than 1 MB.');
      const candidate = ChessLearning.ReinforcementModel.load(JSON.parse(await file.text()));
      if (trainer.running) throw new Error('Stop training before loading a model.');
      model = candidate; trainer.model = model; trainer.lastResult = null;
      trainer.message = `Loaded model with ${model.episodes} completed training ${model.episodes === 1 ? 'game' : 'games'}.`; renderTraining();
    } catch (error) { $('training-status').textContent = error.message; }
    finally { event.target.value = ''; }
  });
  window.addEventListener('pagehide', () => engine.close());
  render();
  renderTraining();
})();
