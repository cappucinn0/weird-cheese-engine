/* A small, trainable softmax policy using episodic REINFORCE, not a search engine. */
(() => {
  const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  // Small shaping bonuses support the main objectives: mate and net material.
  const REWARDS = {
    checkmate: 20, checkmated: -20, materialGain: 0.5, minorDevelopment: 0.08,
    centerPawnDevelopment: 0.04, castling: 0.08, repetition: -0.03, safeEscape: 0.03
  };
  const REWARD_VERSION = 6;
  const SEARCH = { depth: 4, nodesPerReply: 48, tacticalMargin: 0.75, scoreWeight: 4, mate: 100 };
  const FEATURES = ['destination safety', 'safe material', 'pieces retained', 'material retained',
    'opponent material', 'capture value', 'centralization', 'pawn progress', 'gives check',
    'king safety', 'castling', 'promotion', 'pawn move', 'knight move', 'bishop move',
    'rook move', 'queen move', 'king move', 'doubled pawns', 'king move without castling', 'first development',
    'opponent passed pawns', 'first knight move to edge', 'central material', 'safe escape',
    'material balance', 'positional improvement', 'middlegame phase', 'endgame phase',
    'own mobility', 'opponent mobility', 'mobility balance', 'own threatened material', 'opponent threatened material',
    'own undefended material', 'opponent undefended material', 'own hanging queen', 'opponent hanging queen',
    'destination defended', 'destination defenders', 'destination attackers',
    'own pawn center', 'opponent pawn center', 'own knight center', 'opponent knight center',
    'own bishop center', 'opponent bishop center', 'own rook activity', 'opponent rook activity',
    'own early queen activity', 'opponent early queen activity', 'own king shield', 'opponent king shield',
    'own king ring threats', 'opponent king ring threats', 'own endgame king activity', 'opponent endgame king activity',
    'own passed pawn advancement', 'opponent passed pawn advancement', 'own isolated pawns', 'opponent isolated pawns',
    'repeated position', 'own undeveloped minors', 'opponent undeveloped minors'];
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const opponent = color => color === 'w' ? 'b' : 'w';

  function material(game, color) {
    return game.board.reduce((sum, piece) => sum + (piece?.[0] === color ? VALUES[piece[1]] : 0), 0);
  }
  function materialSwing(before, after, color) {
    const balance = position => material(position, color) - material(position, opponent(color));
    return balance(after) - balance(before);
  }
  function pieceCount(game, color) {
    return game.board.filter(piece => piece?.[0] === color && piece[1] !== 'k').length;
  }
  function centrality(index) {
    const row = Math.floor(index / 8), file = index % 8;
    if (row >= 3 && row <= 4 && file >= 3 && file <= 4) return 1;
    return row >= 2 && row <= 5 && file >= 2 && file <= 5 ? 0.5 : 0;
  }
  function centralMaterial(game, color) {
    return game.board.reduce((total, piece, index) => total + (piece?.[0] === color ? VALUES[piece[1]] * centrality(index) : 0), 0);
  }
  function safeEscapes(before, moves, color) {
    if (!moves.length) return 0;
    const position = new ChessGame(); position.restore(before);
    const candidates = [];
    for (const move of moves) {
      const piece = position.board[move.from];
      const threatened = piece?.[0] === color && piece[1] !== 'k' && position.attacked(move.from, opponent(color));
      const action = position.pseudoMoves(move.from).find(candidate => candidate.to === move.to);
      if (!action) throw new Error('Cannot score a move that does not match the reward transition.');
      position.apply(action, move.promotion || 'q');
      if (threatened && !position.attacked(move.to, opponent(color))) candidates.push({ square: move.to, piece: position.board[move.to] });
    }
    // Award the escape only if the piece is still present and safe after the reply.
    return candidates.filter(candidate => position.board[candidate.square] === candidate.piece && !position.attacked(candidate.square, opponent(color))).length;
  }
  function doubledPawns(game, color) {
    const files = Array(8).fill(0);
    game.board.forEach((piece, index) => { if (piece === color + 'p') files[index % 8]++; });
    // Two pawns on a file count as one extra; three count as two extras.
    return files.reduce((count, pawns) => count + Math.max(0, pawns - 1), 0);
  }
  function passedPawns(game, color) {
    const opposingPawns = game.board.flatMap((piece, index) => piece === opponent(color) + 'p' ? [index] : []);
    return game.board.reduce((count, piece, index) => {
      if (piece !== color + 'p') return count;
      const row = Math.floor(index / 8), file = index % 8;
      // Only enemy pawns ahead on the same or adjacent files can prevent a passer.
      // Non-pawn blockers and pawns alongside or behind it do not change this.
      const blocked = opposingPawns.some(enemy => Math.abs(enemy % 8 - file) <= 1
        && (color === 'w' ? Math.floor(enemy / 8) < row : Math.floor(enemy / 8) > row));
      return count + (blocked ? 0 : 1);
    }, 0);
  }
  function phase(game) {
    const units = { p:0, n:1, b:1, r:2, q:4, k:0 };
    return clamp(game.board.reduce((sum,piece) => sum + (piece ? units[piece[1]] : 0),0) / 24,0,1);
  }
  function pieceCenter(game, color, type) {
    return game.board.reduce((sum,piece,index) => sum + (piece === color+type ? centrality(index) : 0),0);
  }
  function isolatedPawns(game, color) {
    const files = Array(8).fill(0);
    game.board.forEach((piece,index) => { if (piece === color+'p') files[index%8]++; });
    return files.reduce((sum,count,file) => sum + (!files[file-1] && !files[file+1] ? count : 0),0);
  }
  function passerProgress(game, color) {
    return game.board.reduce((sum,piece,index) => {
      if (piece !== color+'p') return sum;
      const row = Math.floor(index/8), file = index%8;
      const blocked = game.board.some((enemy,target) => enemy === opponent(color)+'p'
        && Math.abs(target%8-file) <= 1 && (color === 'w' ? Math.floor(target/8)<row : Math.floor(target/8)>row));
      return sum + (blocked ? 0 : clamp((color === 'w' ? 6-row : row-1)/6,0,1));
    },0);
  }
  function kingMetrics(game, color) {
    const index = game.board.indexOf(color+'k');
    if (index < 0) return { shield:0, threats:8, activity:0, shelter:0 };
    const row = Math.floor(index/8), file = index%8, forward = color === 'w' ? -1 : 1;
    let shield = 0, threats = 0;
    for (let dr=-1;dr<=1;dr++) for (let dc=-1;dc<=1;dc++) {
      const r=row+dr,c=file+dc;
      if ((dr || dc) && r>=0 && r<8 && c>=0 && c<8 && game.attacked(r*8+c,opponent(color))) threats++;
    }
    for (let dc=-1;dc<=1;dc++) {
      const r=row+forward,c=file+dc;
      if (r>=0 && r<8 && c>=0 && c<8 && game.board[r*8+c] === color+'p') shield++;
    }
    const home = color === 'w' ? 7 : 0;
    return { shield:shield/3, threats, activity:centrality(index),
      shelter:(file<=2 || file>=6 ? 0.5 : 0) + shield/6 - Math.abs(row-home)/7 };
  }
  function rookActivity(game, color) {
    return game.board.reduce((sum,piece,index) => {
      if (piece !== color+'r') return sum;
      const file=index%8,row=Math.floor(index/8);
      const ownPawn=game.board.some((p,i)=>p===color+'p' && i%8===file);
      const enemyPawn=game.board.some((p,i)=>p===opponent(color)+'p' && i%8===file);
      return sum + (!ownPawn ? (enemyPawn ? 0.5 : 1) : 0) + (row===(color==='w'?1:6) ? 0.5 : 0);
    },0);
  }
  function positionalValue(game, color) {
    const mid=phase(game), king=kingMetrics(game,color);
    const side = owner => {
      const k=owner===color ? king : kingMetrics(game,owner);
      return 0.12*pieceCenter(game,owner,'p') + 0.24*pieceCenter(game,owner,'n')
        + 0.18*pieceCenter(game,owner,'b') + (0.015*mid+0.04*(1-mid))*pieceCenter(game,owner,'q')
        + 0.04*rookActivity(game,owner) + 0.18*mid*k.shelter - 0.02*mid*k.threats
        + 0.18*(1-mid)*k.activity - 0.04*doubledPawns(game,owner) - 0.02*isolatedPawns(game,owner)
        + (0.04+0.08*(1-mid))*passerProgress(game,owner);
    };
    return side(color)-side(opponent(color));
  }
  function evaluate(game, color) {
    return REWARDS.materialGain*(material(game,color)-material(game,opponent(color))) + positionalValue(game,color);
  }
  function repeatedPosition(game) {
    const key=game.positionKey(), old=new ChessGame();
    return game.snapshots.some(snapshot => { old.restore(snapshot); return old.positionKey()===key; });
  }
  function attacksFrom(game, from, target) {
    if (from===target || !game.board[from]) return false;
    const piece=game.board[from], fr=Math.floor(from/8),fc=from%8,r=Math.floor(target/8),c=target%8,dr=r-fr,dc=c-fc;
    if (piece[1]==='p') return dr===(piece[0]==='w'?-1:1) && Math.abs(dc)===1;
    if (piece[1]==='n') return Math.abs(dr)*Math.abs(dc)===2;
    if (piece[1]==='k') return Math.max(Math.abs(dr),Math.abs(dc))===1;
    const diagonal=Math.abs(dr)===Math.abs(dc), straight=(dr===0)!==(dc===0);
    if (!((piece[1]==='b' && diagonal) || (piece[1]==='r' && straight) || (piece[1]==='q' && (diagonal || straight)))) return false;
    for (let rr=fr+Math.sign(dr),cc=fc+Math.sign(dc);rr!==r || cc!==c;rr+=Math.sign(dr),cc+=Math.sign(dc)) if (game.board[rr*8+cc]) return false;
    return true;
  }
  function attackCount(game, target, color) {
    return game.board.reduce((count,piece,index)=>count+(piece?.[0]===color && attacksFrom(game,index,target)?1:0),0);
  }
  function exposure(game, color) {
    let threatened=0,undefended=0,hangingQueen=0;
    game.board.forEach((piece,index)=>{
      if (piece?.[0]!==color || piece[1]==='k') return;
      const attackers=attackCount(game,index,opponent(color)),defenders=attackCount(game,index,color);
      if (attackers) threatened+=VALUES[piece[1]];
      if (!defenders) undefended+=VALUES[piece[1]];
      if (piece[1]==='q' && attackers && !defenders) hangingQueen++;
    });
    return {threatened,undefended,hangingQueen};
  }
  function mobility(game, color) {
    const before=game.snapshot();
    try { if (game.turn!==color) game.enPassant=null; game.turn=color; return game.allMoves().length; }
    finally { game.restore(before); }
  }
  function isCastle(move) {
    return move.piece?.[1] === 'k' && Math.abs(move.to - move.from) === 2;
  }
  function firstKnightEdge(state, move) {
    const original = state.locations[move.from];
    const row = Math.floor(move.to / 8), file = move.to % 8;
    return move.piece?.[1] === 'n' && original?.type === 'n' && original.color === move.color
      && !state.developed[move.color].has(original.id)
      && (file === 0 || file === 7 || row === 0 || row === 7);
  }
  function advanceDevelopment(state, move) {
    const piece = state.locations[move.from];
    const target = state.locations[move.to];
    if (move.piece?.[1] === 'p' && move.captured && !target && move.from % 8 !== move.to % 8) {
      state.locations[move.to + (move.color === 'w' ? 8 : -8)] = null;
    }
    state.locations[move.from] = null;
    state.locations[move.to] = piece;
    const develop = original => {
      if (original && original.type !== 'k') state.developed[original.color].add(original.id);
    };
    develop(piece);
    if (isCastle(move)) {
      const kingSide = move.to > move.from;
      const rookFrom = move.from + (kingSide ? 3 : -4), rookTo = move.from + (kingSide ? 1 : -1);
      develop(state.locations[rookFrom]);
      state.locations[rookTo] = state.locations[rookFrom];
      state.locations[rookFrom] = null;
    }
  }
  function developmentState(history, initialBoard = new ChessGame().board) {
    const state = {
      locations: initialBoard.map((piece, id) => piece ? { id, color: piece[0], type: piece[1] } : null),
      developed: { w: new Set(), b: new Set() }
    };
    for (const move of history) advanceDevelopment(state, move);
    return state;
  }
  function actionBonus(before, after, color) {
    const history=after.history || [], start=before.historyLength ?? history.length;
    const initial=after.snapshots[0]?.board || (start===0 ? before.board : new ChessGame().board);
    const state=developmentState(history.slice(0,start),initial);
    let bonus=0, repeated=false;
    for (let i=start;i<history.length;i++) {
      const move=history[i], original=state.locations[move.from];
      if (move.color===color) {
        if (original?.color===color && !state.developed[color].has(original.id)) {
          if (['b','n'].includes(original.type)) bonus+=REWARDS.minorDevelopment;
          if (original.type==='p' && (color==='w'?[51,52]:[11,12]).includes(original.id)) bonus+=REWARDS.centerPawnDevelopment;
        }
        if (isCastle(move)) bonus+=REWARDS.castling;
        if (history.slice(0,i).some(old=>old.color===color && old.from===move.from && old.to===move.to && old.piece===move.piece && old.promotion===move.promotion)) repeated=true;
      }
      advanceDevelopment(state,move);
    }
    if (repeated || repeatedPosition(after)) bonus+=REWARDS.repetition;
    return bonus+REWARDS.safeEscape*safeEscapes(before,history.slice(start),color);
  }
  function reward(before, after, color, outcome = null) {
    const previous=new ChessGame(); previous.restore(before);
    const terminalBonus=outcome==='win'?REWARDS.checkmate:outcome==='loss'?REWARDS.checkmated:0;
    return terminalBonus + REWARDS.materialGain*materialSwing(before,after,color)
      + positionalValue(after,color)-positionalValue(previous,color)+actionBonus(before,after,color);
  }
  function actions(game) {
    return game.allMoves().flatMap(move => game.board[move.from][1] === 'p' && (move.to < 8 || move.to >= 56)
      ? ['q', 'r', 'b', 'n'].map(promotion => ({ ...move, promotion })) : [move]);
  }
  // Preferences are scores, never bans on rook moves, retreats, or repetitions.
  function policyActions(game) { return actions(game); }
  function features(game, move, color) {
    const before = game.snapshot(), type = game.board[move.from][1];
    const development = developmentState(game.history,game.snapshots[0]?.board || before.board), developedBefore = development.developed[color].size;
    const positionBefore = positionalValue(game,color);
    const candidate = { ...move, color, piece: game.board[move.from] };
    const knightEdge = firstKnightEdge(development, candidate);
    const threatened = type !== 'k' && game.attacked(move.from, opponent(color));
    advanceDevelopment(development, candidate);
    const captured = game.apply(move, move.promotion || 'q');
    let safe = 0;
    for (let i = 0; i < 64; i++) {
      const piece = game.board[i];
      if (piece?.[0] === color && !game.attacked(i, opponent(color))) safe += VALUES[piece[1]];
    }
    const row = Math.floor(move.to / 8), column = move.to % 8;
    const vector = [
      game.attacked(move.to, opponent(color)) ? -VALUES[game.board[move.to][1]] / 9 : 0,
      safe / 39, pieceCount(game, color) / 15, material(game, color) / 39,
      material(game, opponent(color)) / 39, captured ? VALUES[captured[1]] / 9 : 0,
      1 - (Math.abs(3.5 - row) + Math.abs(3.5 - column)) / 7,
      type === 'p' ? (color === 'w' ? 6 - row : row - 1) / 6 : 0,
      game.inCheck(opponent(color)) ? 1 : 0,
      (game.board.indexOf(color + 'k') % 8 < 3 || game.board.indexOf(color + 'k') % 8 > 5) ? 1 : 0,
      move.castle ? 1 : 0, move.promotion ? VALUES[move.promotion] / 9 : 0,
      ...['p','n','b','r','q','k'].map(t => type === t ? 1 : 0),
      doubledPawns(game, color) / 8,
      type === 'k' && !move.castle ? 1 : 0,
      development.developed[color].size - developedBefore,
      passedPawns(game, opponent(color)) / 8,
      knightEdge ? 1 : 0,
      centralMaterial(game, color) / 39,
      threatened && !game.attacked(move.to, opponent(color)) ? 1 : 0
    ];
    const enemy=opponent(color), mid=phase(game), ownExposure=exposure(game,color), enemyExposure=exposure(game,enemy);
    const ownMobility=mobility(game,color), enemyMobility=mobility(game,enemy);
    const ownKing=kingMetrics(game,color), enemyKing=kingMetrics(game,enemy);
    const ownDefenders=attackCount(game,move.to,color), enemyAttackers=attackCount(game,move.to,enemy);
    const earlyQueen=owner=>mid*game.board.reduce((count,piece,index)=>count+(piece===owner+'q' && Math.floor(index/8)!==(owner==='w'?7:0)?1:0),0);
    const undeveloped=owner=>game.board.reduce((count,piece,index)=>count+(piece?.[0]===owner && ['b','n'].includes(piece[1])
      && development.locations[index]?.type===piece[1] && !development.developed[owner].has(development.locations[index].id)?1:0),0);
    vector.push((material(game,color)-material(game,enemy))/39, positionalValue(game,color)-positionBefore, mid, 1-mid,
      ownMobility/64, enemyMobility/64, (ownMobility-enemyMobility)/64,
      ownExposure.threatened/39, enemyExposure.threatened/39, ownExposure.undefended/39, enemyExposure.undefended/39,
      ownExposure.hangingQueen, enemyExposure.hangingQueen, ownDefenders?1:0, ownDefenders/8, enemyAttackers/8,
      ...['p','n','b'].flatMap(t=>[pieceCenter(game,color,t)/8,pieceCenter(game,enemy,t)/8]),
      rookActivity(game,color)/4, rookActivity(game,enemy)/4, earlyQueen(color), earlyQueen(enemy),
      ownKing.shield, enemyKing.shield, ownKing.threats/8, enemyKing.threats/8,
      (1-mid)*ownKing.activity, (1-mid)*enemyKing.activity,
      passerProgress(game,color)/8, passerProgress(game,enemy)/8, isolatedPawns(game,color)/8, isolatedPawns(game,enemy)/8,
      repeatedPosition(game)?1:0, undeveloped(color)/4, undeveloped(enemy)/4);
    game.restore(before);
    if (vector.length!==64 || !vector.every(Number.isFinite)) throw new Error('Invalid 64-feature policy vector.');
    return vector;
  }
  function tacticalActions(game) {
    const color=game.turn, before=game.snapshot(), moves=[];
    for (let from=0;from<64;from++) {
      const piece=game.board[from];
      if (piece?.[0]!==color) continue;
      for (const move of game.pseudoMoves(from)) {
        const promotes=piece[1]==='p' && (move.to<8 || move.to>=56);
        if (!game.board[move.to] && !move.enPassant && !promotes) continue;
        for (const promotion of promotes?['q','r','b','n']:[undefined]) {
          try { game.apply(move,promotion || 'q'); if (!game.inCheck(color)) moves.push(promotion?{...move,promotion}:move); }
          finally { game.restore(before); }
        }
      }
    }
    return moves;
  }
  function quiescence(game, color, depth, budget, alpha=-Infinity, beta=Infinity) {
    const checked=game.inCheck(), maximizing=game.turn===color;
    let moves=checked?actions(game):tacticalActions(game);
    if (checked && !moves.length) return maximizing?-SEARCH.mate:SEARCH.mate;
    if (insufficient(game) || game.halfmoveClock>=100) return 0;
    if (!checked && !moves.length && !game.board.some((piece,index)=>piece?.[0]===game.turn && game.legalMoves(index).length)) return 0;
    const standing=evaluate(game,color);
    if (depth<=0 || budget.remaining--<=0) return standing;
    let best=checked?(maximizing?-Infinity:Infinity):standing;
    if (!checked) {
      if (maximizing) { if (best>=beta) return best; alpha=Math.max(alpha,best); }
      else { if (best<=alpha) return best; beta=Math.min(beta,best); }
    }
    moves.sort((a,b)=>{
      const gain=m=>VALUES[game.board[m.to]?.[1]] || (m.enPassant?1:0);
      return gain(b)-gain(a) + (VALUES[b.promotion] || 0)-(VALUES[a.promotion] || 0);
    });
    const before=game.snapshot();
    for (const move of moves) {
      let value;
      try { game.apply(move,move.promotion || 'q'); value=quiescence(game,color,depth-1,budget,alpha,beta); }
      finally { game.restore(before); }
      best=maximizing?Math.max(best,value):Math.min(best,value);
      if (maximizing) alpha=Math.max(alpha,best); else beta=Math.min(beta,best);
      if (beta<=alpha || budget.remaining<=0) break;
    }
    return Number.isFinite(best)?best:standing;
  }
  function previewMove(game, move, {quiescenceDepth=SEARCH.depth}={}) {
    const before=game.snapshot(), preview=new ChessGame(), color=game.turn, baseline=evaluate(game,color);
    preview.restore(before); preview.history=[...game.history]; preview.snapshots=[...game.snapshots,before];
    const piece=preview.board[move.from], captured=preview.apply(move,move.promotion || 'q');
    preview.history.push({from:move.from,to:move.to,color,piece,captured,promotion:move.promotion || null});
    const replies=actions(preview);
    if (!replies.length) return {reward:preview.inCheck()?SEARCH.mate:-baseline,mate:preview.inCheck()};
    if (insufficient(preview) || preview.halfmoveClock>=100) return {reward:-baseline,mate:false};
    const bonus=actionBonus(before,preview,color), afterMove=preview.snapshot();
    let worst=Infinity;
    for (const reply of replies) {
      try {
        preview.apply(reply,reply.promotion || 'q');
        worst=Math.min(worst,quiescence(preview,color,quiescenceDepth,{remaining:SEARCH.nodesPerReply}));
      } finally { preview.restore(afterMove); }
    }
    return {reward:worst-baseline+bonus,mate:false};
  }
  function previewReward(game, move, options) { return previewMove(game,move,options).reward; }
  function insufficient(game) {
    const pieces = game.board.flatMap((p, i) => p && p[1] !== 'k' ? [{ type: p[1], square: i }] : []);
    if (!pieces.length) return true;
    if (pieces.length === 1 && ['b', 'n'].includes(pieces[0].type)) return true;
    return pieces.every(p => p.type === 'b') && new Set(pieces.map(p => (Math.floor(p.square / 8) + p.square % 8) % 2)).size === 1;
  }
  function terminal(game, color, repetitions, maxPlies = 200) {
    const status = game.status();
    if (status === 'checkmate') return { outcome: game.turn === color ? 'loss' : 'win', reason: 'Checkmate' };
    if (status === 'stalemate') return { outcome: 'draw', reason: 'Stalemate' };
    if (insufficient(game)) return { outcome: 'draw', reason: 'Insufficient material' };
    if (game.halfmoveClock >= 100) return { outcome: 'draw', reason: 'Fifty-move rule' };
    if ((repetitions.get(game.positionKey()) || 0) >= 3) return { outcome: 'draw', reason: 'Threefold repetition' };
    if (game.history.length >= maxPlies) return { outcome: 'truncated', reason: 'Training move limit' };
    return null;
  }

  class ReinforcementModel {
    constructor() {
      this.weights = FEATURES.map(() => 0);
      this.baselines = [];
      this.episodes = 0;
      this.updates = 0;
      this.stats = { win: 0, loss: 0, draw: 0, truncated: 0 };
      this.recent = [];
      this.gamma = 0.97;
      this.learningRate = 0.025;
      this.seed = 78533;
    }
    random() {
      this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }
    choose(game, { greedy = false } = {}) {
      const candidates=policyActions(game), color=game.turn;
      if (!candidates.length) throw new Error('No legal moves for the learner.');
      const previews=candidates.map(move=>({move,...previewMove(game,move)}));
      const mates=previews.filter(candidate=>candidate.mate), best=Math.max(...previews.map(candidate=>candidate.reward));
      // Only clear tactical blunders are excluded; opening and positional
      // preferences never prohibit legal retreats, repetitions, or rook moves.
      const choices=mates.length?mates:previews.filter(candidate=>candidate.reward+1e-12>=best-SEARCH.tacticalMargin);
      const moves = choices.map(candidate => candidate.move);
      const vectors = moves.map(move => features(game, move, color));
      const scores = vectors.map((vector,index) => vector.reduce((sum,value,i)=>sum+value*this.weights[i],0)
        + SEARCH.scoreWeight*clamp(choices[index].reward,-10,10));
      const max = Math.max(...scores), exp = scores.map(score => Math.exp(score - max)), total = exp.reduce((a,b) => a+b,0);
      const probabilities = exp.map(value => value / total);
      let chosen = scores.indexOf(max);
      if (!greedy) {
        let value = this.random();
        chosen = moves.length - 1;
        for (let i = 0; i < moves.length; i++) { value -= probabilities[i]; if (value <= 0) { chosen = i; break; } }
      }
      const expected = FEATURES.map((_, j) => vectors.reduce((sum, vector, i) => sum + probabilities[i] * vector[j], 0));
      return { move: moves[chosen], gradient: vectors[chosen].map((value, i) => value - expected[i]), probabilities,
        moves, previewRewards: choices.map(candidate => candidate.reward), previewReward: choices[chosen].reward };
    }
    learn(trajectory, result) {
      if (!trajectory.length) throw new Error('Cannot learn from an empty game.');
      let value = 0;
      const changes = FEATURES.map(() => 0);
      for (let t = trajectory.length - 1; t >= 0; t--) {
        value = trajectory[t].reward + this.gamma * value;
        const baseline = this.baselines[t] ?? 0;
        const advantage = clamp(value - baseline, -5, 5);
        for (let j = 0; j < changes.length; j++) changes[j] += Math.pow(this.gamma, t) * advantage * trajectory[t].gradient[j];
        this.baselines[t] = baseline + 0.1 * (value - baseline);
      }
      for (let j = 0; j < this.weights.length; j++) this.weights[j] = clamp(this.weights[j] + this.learningRate * changes[j], -20, 20);
      this.updates += trajectory.length;
      this.episodes++;
      this.stats[result.outcome]++;
      this.recent.push({ episode: this.episodes, reward: trajectory.reduce((sum, step) => sum + step.reward, 0), retained: result.retained, outcome: result.outcome });
      this.recent = this.recent.slice(-100);
    }
    export() {
      return { version: 1, algorithm: 'REINFORCE-linear-softmax', features: FEATURES, weights: [...this.weights], baselines: [...this.baselines], episodes: this.episodes, updates: this.updates, stats: { ...this.stats }, recent: this.recent.map(row => ({ ...row })), gamma: this.gamma, learningRate: this.learningRate, seed: this.seed, opponent: { name: 'Stockfish 18 lite', elo: 1320, requestedElo: 1000 }, rewardVersion: REWARD_VERSION };
    }
    static load(data) {
      const finite = value => typeof value === 'number' && Number.isFinite(value);
      const integer = value => Number.isSafeInteger(value) && value >= 0;
      const legacy = data?.rewardVersion < REWARD_VERSION;
      const featureCounts = { 1: 18, 2: 21, 3: 23, 4: 25, 5: 25, [REWARD_VERSION]: FEATURES.length };
      const expectedFeatures = FEATURES.slice(0, featureCounts[data?.rewardVersion] ?? 0);
      if (!data || data.version !== 1 || ![1, 2, 3, 4, 5, REWARD_VERSION].includes(data.rewardVersion) || data.algorithm !== 'REINFORCE-linear-softmax' || JSON.stringify(data.features) !== JSON.stringify(expectedFeatures)
        || !Array.isArray(data.weights) || data.weights.length !== expectedFeatures.length || !data.weights.every(v => finite(v) && Math.abs(v) <= 20)
        || !Array.isArray(data.baselines) || data.baselines.length > 200 || !data.baselines.every(v => finite(v) && Math.abs(v) <= 200)
        || !integer(data.episodes) || !integer(data.updates) || !integer(data.seed) || data.seed > 4294967295
        || !finite(data.gamma) || data.gamma <= 0 || data.gamma > 1 || !finite(data.learningRate) || data.learningRate <= 0 || data.learningRate > 1
        || !data.stats || !['win','loss','draw','truncated'].every(k => integer(data.stats[k]))
        || Object.values(data.stats).reduce((a,b) => a+b,0) !== data.episodes
        || !Array.isArray(data.recent) || data.recent.length > 100 || !data.recent.every(row => row && integer(row.episode) && row.episode <= data.episodes && finite(row.reward) && finite(row.retained) && row.retained >= 0 && row.retained <= 1 && ['win','loss','draw','truncated'].includes(row.outcome))) {
        throw new Error('This file is not a compatible Weird Cheese model checkpoint.');
      }
      const model = new ReinforcementModel();
      for (const key of ['weights','baselines','episodes','updates','seed','gamma','learningRate','stats','recent']) model[key] = structuredClone(data[key]);
      // Preserve earlier learning, but don't mix returns from different rewards.
      if (legacy) { model.weights.push(...Array(FEATURES.length - model.weights.length).fill(0)); model.baselines = []; model.recent = []; }
      return model;
    }
  }
  globalThis.ChessLearning = { ReinforcementModel, material, materialSwing, pieceCount, reward, actions, policyActions, features,
    previewReward, terminal, doubledPawns, passedPawns, centrality, centralMaterial, safeEscapes,
    phase, positionalValue, evaluate, kingMetrics, isolatedPawns, passerProgress, rookActivity, attackCount, exposure,
    tacticalActions, quiescence, FEATURES, REWARDS, REWARD_VERSION, SEARCH };
})();
