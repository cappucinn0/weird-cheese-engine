/* Open tests/index.html; add ?stockfish=1 to include the real WASM opponent. */
(async () => {
  const results = [];
  const check = (name, value) => { if (!value) throw new Error(name); };
  const test = async (name, body) => {
    try { await body(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: error.message }); }
    const row = document.createElement('li'), result = results.at(-1);
    row.className = result.passed ? 'pass' : 'fail'; row.textContent = `${result.passed ? 'PASS' : 'FAIL'}: ${name}${result.error ? ': ' + result.error : ''}`;
    document.getElementById('results').append(row);
  };
  const sq = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
  const move = (game, from, to, promotion) => game.move(sq(from), sq(to), promotion);
  const position = (pieces, turn = 'w') => {
    const game = new ChessGame(); game.board.fill(null); game.turn = turn;
    game.castling = { w: {k:false,q:false}, b: {k:false,q:false} };
    for (const [square, piece] of Object.entries(pieces)) game.board[sq(square)] = piece;
    return game;
  };
  const perft = (game, depth) => {
    if (!depth) return 1;
    let nodes = 0;
    for (const action of ChessLearning.actions(game)) { const state = game.snapshot(); game.apply(action, action.promotion); nodes += perft(game, depth - 1); game.restore(state); }
    return nodes;
  };
  await test('Initial FEN and perft 20 / 400 / 8902', () => {
    const g = new ChessGame(); check('FEN', g.fen() === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    for (const [depth, count] of [[1,20],[2,400],[3,8902]]) check('perft '+depth, perft(g,depth) === count);
  });
  await test('Illegal moves rejected; turns enforced; captures undo correctly', () => {
    const g = new ChessGame(); check('illegal', !move(g,'e2','e5')); check('e4',move(g,'e2','e4')); check('turn',!move(g,'d2','d4'));
    move(g,'d7','d5'); move(g,'e4','d5'); check('capture',g.history.at(-1).captured === 'bp');
    g.undo(); check('undo',g.board[sq('d5')] === 'bp' && g.board[sq('e4')] === 'wp');
  });
  await test('FEN counters survive speculative policy decisions and undo', () => {
    const g = new ChessGame(); move(g,'g1','f3'); move(g,'g8','f6'); check('clocks',g.halfmoveClock === 2 && g.fullmoveNumber === 2);
    const fen = g.fen(); new ChessLearning.ReinforcementModel().choose(g); check('speculation unchanged',g.fen() === fen);
    g.undo(); check('undo clocks',g.halfmoveClock === 1 && g.fullmoveNumber === 1); move(g,'e7','e5'); check('pawn reset',g.halfmoveClock === 0);
  });
  await test('En passant works and cannot expose the king', () => {
    let g = new ChessGame(); for (const [a,b] of [['e2','e4'],['a7','a6'],['e4','e5'],['d7','d5']]) move(g,a,b);
    check('capture',move(g,'e5','d6') && !g.board[sq('d5')]);
    g = position({e5:'wk',f5:'wp',g5:'bp',h5:'br',a8:'bk'}); g.enPassant = sq('g6'); check('pinned',!move(g,'f5','g6'));
  });
  await test('Castling, undo rights, and castling through check', () => {
    let g = position({e1:'wk',h1:'wr',a8:'bk'}); g.castling.w.k = true;
    check('castle',move(g,'e1','g1') && g.board[sq('f1')] === 'wr'); g.undo(); check('rights',g.castling.w.k && g.board[sq('h1')] === 'wr');
    g = position({e1:'wk',h1:'wr',a8:'bk',f8:'br'}); g.castling.w.k = true; check('through check',!move(g,'e1','g1'));
  });
  await test('All four promotions are separate policy actions', () => {
    const g = position({e1:'wk',h8:'bk',a7:'wp'}); const choices = ChessLearning.actions(g).filter(m => m.from === sq('a7'));
    check('four actions',choices.length === 4);
    for (const type of ['q','r','b','n']) { const p = position({e1:'wk',h8:'bk',a7:'wp'}); check(type,move(p,'a7','a8',type) && p.board[sq('a8')] === 'w'+type); }
  });
  await test('Checkmate and stalemate recognized', () => {
    const g = new ChessGame(); for (const [a,b] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']]) move(g,a,b);
    check('mate',ChessLearning.terminal(g,'w',new Map()).outcome === 'loss' && g.history.at(-1).notation === 'Qh4#');
    check('stalemate',ChessLearning.terminal(position({a8:'bk',c6:'wk',b6:'wq'},'b'),'w',new Map()).reason === 'Stalemate');
  });
  await test('Training draws and move limit are explicit', () => {
    let g = position({a1:'wk',h8:'bk'}); check('bare kings',ChessLearning.terminal(g,'w',new Map()).reason === 'Insufficient material');
    g = new ChessGame(); g.halfmoveClock = 100; check('50 move',ChessLearning.terminal(g,'w',new Map()).reason === 'Fifty-move rule');
    g.halfmoveClock = 0; check('repetition',ChessLearning.terminal(g,'w',new Map([[g.positionKey(),3]])).reason === 'Threefold repetition');
    move(g,'e2','e4'); move(g,'e7','e5'); check('cap',ChessLearning.terminal(g,'w',new Map(),2).outcome === 'truncated');
  });
  await test('Repetition keys ignore unusable en passant targets', () => {
    const g = new ChessGame(); move(g,'e2','e4'); const withTarget = g.positionKey(); g.enPassant = null; check('key',g.positionKey() === withTarget);
  });
  const near = (actual,expected) => Math.abs(actual-expected)<1e-10;
  const fv = (vector,name) => vector[ChessLearning.FEATURES.indexOf(name)];
  const stateOf = g => JSON.stringify({state:g.snapshot(),history:g.history,snapshots:g.snapshots});
  const mirror = g => {
    g.board=g.board.slice().reverse().map(p=>p?(p[0]==='w'?'b':'w')+p[1]:null);
    g.turn='b'; return g;
  };
  await test('Exactly 64 named, finite features and 64 learned weights', () => {
    const g=new ChessGame(), before=stateOf(g), model=new ChessLearning.ReinforcementModel();
    check('64 unique names',ChessLearning.FEATURES.length===64 && new Set(ChessLearning.FEATURES).size===64);
    check('64 zero weights',model.weights.length===64 && model.weights.every(w=>w===0));
    for (const m of ChessLearning.actions(g)) {
      const v=ChessLearning.features(g,m,'w');
      check('64 finite features',v.length===64 && v.every(Number.isFinite));
    }
    check('features preserve complete state',stateOf(g)===before);
  });
  await test('Expanded features measure mobility, defenders, threats, and phase', () => {
    const g=position({a1:'wk',h8:'bk',d4:'wq',d1:'wr',d8:'br',b1:'wn'});
    const m=ChessLearning.actions(g).find(m=>m.from===sq('b1') && m.to===sq('c3'));
    const v=ChessLearning.features(g,m,'w');
    check('own mobility',fv(v,'own mobility')>0);
    check('opponent mobility',fv(v,'opponent mobility')>0);
    check('threatened material visible',fv(v,'own threatened material')>0);
    check('phase complement',near(fv(v,'middlegame phase')+fv(v,'endgame phase'),1));
    check('defended destination represented',fv(v,'destination defenders')>=0);
    check('knight center represented',fv(v,'own knight center')>0);
  });
  await test('Attack counts respect pawn direction and blocked sliders', () => {
    const g=position({a1:'wk',h8:'bk',d4:'wp',c3:'wn',e4:'wr',e6:'bp'});
    check('pawn attacks diagonally',ChessLearning.attackCount(position({a1:'wk',h8:'bk',d4:'wp'}),sq('e5'),'w')===1);
    check('pawn does not attack straight',!ChessLearning.tacticalActions(g).some(m=>m.from===sq('d4') && m.to===sq('d5')));
    check('rook blocked',ChessLearning.attackCount(g,sq('e8'),'w')===0);
    check('rook sees blocker',ChessLearning.attackCount(g,sq('e6'),'w')>0);
  });
  await test('All legal rook moves, home retreats, and repeated moves remain available', () => {
    const rook=position({e1:'wk',h8:'bk',a1:'wr',b1:'wn',c1:'wb'});
    check('rook not banned',ChessLearning.policyActions(rook).some(m=>m.from===sq('a1')));
    const g=new ChessGame();
    for (const [a,b] of [['g1','f3'],['g8','f6'],['f3','g1'],['f6','g8']]) check(a+b,move(g,a,b));
    check('all legal actions remain',JSON.stringify(ChessLearning.policyActions(g))===JSON.stringify(ChessLearning.actions(g)));
    check('repeated move allowed',ChessLearning.policyActions(g).some(m=>m.from===sq('g1') && m.to===sq('f3')));
    move(g,'g1','f3'); move(g,'a7','a6');
    check('home retreat allowed',ChessLearning.policyActions(g).some(m=>m.from===sq('f3') && m.to===sq('g1')));
  });
  await test('Holding a central piece or material lead earns no repeated reward', () => {
    for (const color of ['w','b']) {
      const g=position({a1:'wk',h8:'bk',d4:color+'q',c3:color+'n'},color);
      check('no reward rent',near(ChessLearning.reward(g.snapshot(),g,color),0));
      check('mate wins dominate',near(ChessLearning.reward(g.snapshot(),g,color,'win'),20));
      check('mate loss dominates',near(ChessLearning.reward(g.snapshot(),g,color,'loss'),-20));
    }
  });
  await test('Material rewards use net changes for either color and every piece value', () => {
    for (const color of ['w','b']) for (const [type,value] of [['p',1],['n',3],['b',3],['r',5],['q',9]]) {
      const enemy=color==='w'?'b':'w',g=position({a1:'wk',h8:'bk',h4:enemy+type},color),before=g.snapshot();
      const old=ChessLearning.positionalValue(g,color); g.board[sq('h4')]=null;
      check('gain amount',ChessLearning.materialSwing(before,g,color)===value);
      check('opposite perspective',ChessLearning.materialSwing(before,g,enemy)===-value);
      check('scaled net gain',near(ChessLearning.reward(before,g,color)-(ChessLearning.positionalValue(g,color)-old),value*0.5));
    }
  });
  await test('Capture and recapture are netted; an equal trade has zero material swing', () => {
    for (const [victim,net] of [['p',-4],['r',0],['q',4]]) {
      const g=position({a1:'wk',h8:'bk',b1:'wr',b5:'b'+victim,b8:'br'}),before=g.snapshot();
      check('capture',move(g,'b1','b5')); check('recapture',move(g,'b8','b5'));
      check('exchange balance',ChessLearning.materialSwing(before,g,'w')===net);
    }
  });
  await test('Promotions and en passant use actual material changes', () => {
    for (const [piece,gain] of [['q',8],['r',4],['b',2],['n',2]]) {
      const g=position({e1:'wk',h8:'bk',a7:'wp'}),before=g.snapshot();
      check('promotion',move(g,'a7','a8',piece)); check('gain',ChessLearning.materialSwing(before,g,'w')===gain);
    }
    const g=position({a1:'wk',h8:'bk',e5:'wp',d5:'bp'});g.enPassant=sq('d6');
    const before=g.snapshot();check('en passant',move(g,'e5','d6'));check('pawn gained',ChessLearning.materialSwing(before,g,'w')===1);
  });
  await test('Small first-development bonuses cannot be collected by shuffling', () => {
    const g=new ChessGame();let before=g.snapshot(),old=ChessLearning.positionalValue(g,'w');
    move(g,'g1','f3');move(g,'a7','a6');
    check('first minor bonus',near(ChessLearning.reward(before,g,'w')-(ChessLearning.positionalValue(g,'w')-old),ChessLearning.REWARDS.minorDevelopment));
    move(g,'f3','g1');move(g,'a6','a5');
    before=g.snapshot();old=ChessLearning.positionalValue(g,'w');move(g,'g1','f3');move(g,'h7','h6');
    check('repeat gets small penalty, no development bonus',near(ChessLearning.reward(before,g,'w')-(ChessLearning.positionalValue(g,'w')-old),ChessLearning.REWARDS.repetition));
  });
  await test('Center preference is stronger for a knight than a queen', () => {
    const improvement=type=>{
      const g=position({a1:'wk',h8:'bk',a4:'w'+type}),old=ChessLearning.positionalValue(g,'w');
      g.board[sq('a4')]=null;g.board[sq('d4')]='w'+type;
      return ChessLearning.positionalValue(g,'w')-old;
    };
    check('knight center bonus',improvement('n')>0);
    check('queen is not overrewarded',improvement('n')>improvement('q'));
  });
  await test('King preferences change with phase and allow central activity in endgames', () => {
    check('opening phase',ChessLearning.phase(new ChessGame())===1);
    const late=position({d3:'wk',h8:'bk'}),old=ChessLearning.positionalValue(late,'w');
    check('king endgame move',move(late,'d3','e4'));
    check('endgame activity rewarded',ChessLearning.positionalValue(late,'w')>old);
    check('no blanket king penalty',ChessLearning.reward(late.snapshots[0],late,'w')>0);
    const early=new ChessGame();move(early,'e2','e4');move(early,'a7','a6');
    const previous=ChessLearning.positionalValue(early,'w');check('early king move legal',move(early,'e1','e2'));
    check('early exposure discouraged',ChessLearning.positionalValue(early,'w')<previous);
  });
  await test('Pawn structure is a positional change rather than a recurring tax', () => {
    const g=position({a1:'wk',h8:'bk',c3:'wp',c4:'wp'});
    check('doubled count',ChessLearning.doubledPawns(g,'w')===1);
    check('isolated count',ChessLearning.isolatedPawns(g,'w')===2);
    check('no recurring tax',near(ChessLearning.reward(g.snapshot(),g,'w'),0));
    const initial=new ChessGame();check('no opening passers',ChessLearning.passedPawns(initial,'w')===0 && ChessLearning.passedPawns(initial,'b')===0);
    for (const square of ['c6','d6','e6']) check('white passer blocked',ChessLearning.passedPawns(position({a1:'wk',h8:'bk',d4:'wp',[square]:'bp'}),'w')===0);
    check('black direction',ChessLearning.passedPawns(position({a1:'wk',h8:'bk',d5:'bp',d3:'wp'}),'b')===0);
  });
  await test('Evaluation is symmetric when colors and board orientation are reversed', () => {
    const g=position({a1:'wk',h8:'bk',c3:'wn',d4:'wp',e6:'bp',h7:'br'}),value=ChessLearning.evaluate(g,'w');
    check('opposite color value',near(value,-ChessLearning.evaluate(g,'b')));
    mirror(g);check('orientation symmetry',near(value,ChessLearning.evaluate(g,'b')));
  });
  await test('Repetition is mildly discouraged without banning a draw-saving move', () => {
    const g=new ChessGame();move(g,'g1','f3');move(g,'g8','f6');
    const before=g.snapshot(),old=ChessLearning.positionalValue(g,'w');
    move(g,'f3','g1');move(g,'f6','g8');
    check('small repeat penalty',near(ChessLearning.reward(before,g,'w')-(ChessLearning.positionalValue(g,'w')-old),-0.03));
    check('legal moves still all available',ChessLearning.policyActions(g).length===ChessLearning.actions(g).length);
  });
  await test('Unsafe higher-value capture no longer overrides saving the queen', () => {
    const g=position({a1:'wk',a8:'bk',h4:'wq',h8:'br',b2:'wp',c3:'bn'});
    const bad=ChessLearning.actions(g).find(m=>m.from===sq('b2') && m.to===sq('c3'));
    check('sees loss despite taking knight',ChessLearning.previewReward(g,bad)<-1);
    for (const greedy of [false,true]) {
      const choice=new ChessLearning.ReinforcementModel().choose(g,{greedy});
      check('bad capture excluded',choice.moves.every(m=>m.from!==bad.from || m.to!==bad.to));
      check('queen addressed',choice.move.from===sq('h4'));
    }
  });
  await test('Queen-for-pawn opening blunder is rejected for both colors', () => {
    for (const color of ['w','b']) {
      const g=position({e1:'wk',e8:'bk',h5:'wq',e4:'wp',e5:'bp',c6:'bn'});
      const square=name=>color==='w'?sq(name):63-sq(name);
      if (color==='b') mirror(g);
      const bad=ChessLearning.actions(g).find(m=>m.from===square('h5') && m.to===square('e5'));
      check('foresees queen loss',ChessLearning.previewReward(g,bad)<-2);
      const choice=new ChessLearning.ReinforcementModel().choose(g,{greedy:true});
      check('not bad capture',choice.moves.every(m=>m.from!==bad.from || m.to!==bad.to));
    }
  });
  await test('Quiescence sees the recapture after an exchange that two plies cut short', () => {
    const g=position({a1:'wk',h8:'bk',d1:'wr',d4:'wq',d5:'bq',d8:'br'});
    const action=ChessLearning.actions(g).find(m=>m.from===sq('d4') && m.to===sq('d5'));
    const shallow=ChessLearning.previewReward(g,action,{quiescenceDepth:0}),extended=ChessLearning.previewReward(g,action);
    check('later recapture changes evaluation',extended>shallow+1.5);
    check('net winning exchange',extended>2);
  });
  await test('Quiescence tactical moves include en passant and all promotion types', () => {
    const ep=position({a1:'wk',h8:'bk',e5:'wp',d5:'bp'});ep.enPassant=sq('d6');
    check('en passant searched',ChessLearning.tacticalActions(ep).some(m=>m.enPassant));
    const promotion=position({e1:'wk',h8:'bk',a7:'wp'});
    check('all promotions searched',ChessLearning.tacticalActions(promotion).filter(m=>m.from===sq('a7')).length===4);
    const pinned=position({e1:'wk',h8:'bk',e8:'br',e2:'wn',c3:'bq'});
    check('illegal pinned capture excluded',!ChessLearning.tacticalActions(pinned).some(m=>m.from===sq('e2') && m.to===sq('c3')));
  });
  await test('Mate threats outrank positional bonuses and captures', () => {
    const g=new ChessGame();move(g,'f2','f3');move(g,'e7','e5');
    const bad=ChessLearning.actions(g).find(m=>m.from===sq('g2') && m.to===sq('g4'));
    check('sees mate',ChessLearning.previewReward(g,bad)<-50);
    check('mate avoided',new ChessLearning.ReinforcementModel().choose(g).moves.every(m=>m.from!==bad.from || m.to!==bad.to));
    move(g,'g2','g4');
    const choice=new ChessLearning.ReinforcementModel().choose(g,{greedy:true});
    check('takes mate',choice.move.from===sq('d8') && choice.move.to===sq('h4'));
  });
  await test('Stalemate preview evaluates the draw instead of retaining a material lead', () => {
    const g=position({c6:'wk',a8:'bk',b5:'wq'});
    const action=ChessLearning.actions(g).find(m=>m.from===sq('b5') && m.to===sq('b6'));
    check('stalemate move legal',action);
    check('draw forfeits material advantage',ChessLearning.previewReward(g,action)<-4);
  });
  await test('Search, features, and greedy inference preserve live state and model', () => {
    const g=new ChessGame();move(g,'e2','e4');move(g,'e7','e5');
    const before=stateOf(g),model=new ChessLearning.ReinforcementModel(),saved=JSON.stringify(model.export());
    const result=model.choose(g,{greedy:true});
    check('board and undo unchanged',stateOf(g)===before);
    check('no preview learning',JSON.stringify(model.export())===saved);
    check('legal move',g.legalMoves(result.move.from).some(m=>m.to===result.move.to));
    check('normalized',near(result.probabilities.reduce((a,b)=>a+b,0),1));
    check('64 finite gradients',result.gradient.length===64 && result.gradient.every(Number.isFinite));
  });
  await test('REINFORCE updates the expanded weights and changes action probabilities', () => {
    const g=new ChessGame(),model=new ChessLearning.ReinforcementModel(),before=model.choose(g),old=[...model.weights];
    model.learn([{gradient:before.gradient,reward:1}],{outcome:'win',retained:1});
    check('weights changed',model.weights.some((w,i)=>w!==old[i]));
    check('new feature weights learn',model.weights.slice(25).some(w=>Math.abs(w)>1e-12));
    check('policy changed',model.choose(g).probabilities.some((p,i)=>Math.abs(p-before.probabilities[i])>1e-8));
    check('correct counters',model.episodes===1 && model.updates===1 && model.stats.win===1);
  });
  await test('64-weight checkpoints roundtrip and malformed dimensions are rejected', () => {
    const model=new ChessLearning.ReinforcementModel(),data=model.export();
    check('roundtrip',JSON.stringify(ChessLearning.ReinforcementModel.load(data).export())===JSON.stringify(data));
    for (const bad of [{...data,weights:Array(63).fill(0)},{...data,weights:Array(65).fill(0)},{...data,weights:Array(64).fill(NaN)},
      {...data,features:data.features.slice().reverse()},{...data,rewardVersion:99},{...data,episodes:1},{...data,gamma:NaN}]) {
      let rejected=false;try { ChessLearning.ReinforcementModel.load(bad); } catch { rejected=true; }
      check('invalid checkpoint rejected',rejected);
    }
  });
  await test('All five older checkpoint formats preserve weights and upgrade to exactly 64', () => {
    for (const [version,count] of [[1,18],[2,21],[3,23],[4,25],[5,25]]) {
      const data=new ChessLearning.ReinforcementModel().export();
      data.rewardVersion=version;data.features=data.features.slice(0,count);data.weights=Array.from({length:count},(_,i)=>i/100);
      data.episodes=1;data.updates=3;data.stats.loss=1;data.baselines=[1.2];data.recent=[{episode:1,reward:-2,retained:0.5,outcome:'loss'}];
      const model=ChessLearning.ReinforcementModel.load(data);
      check('all prior coefficients kept',model.weights.slice(0,count).every((w,i)=>w===data.weights[i]));
      check('39 or more new coefficients zero',model.weights.length===64 && model.weights.slice(count).every(w=>w===0));
      check('training totals kept',model.episodes===1 && model.updates===3 && model.stats.loss===1);
      check('reward scale reset',!model.baselines.length && !model.recent.length && model.export().rewardVersion===6);
    }
  });
  await test('Stopping discards partial training and unlocks the board', async () => {
    const g=new ChessGame(),model=new ChessLearning.ReinforcementModel();let session;
    const engine={load:async()=>{},newGame:async()=>{},bestMove:async game=>{session.stop();return game.allMoves()[0];}};
    session=new TrainingSession(g,model,engine);const result=await session.run({episodes:2});
    check('stopped',result.stopped && result.completed===0 && !session.running);
    check('no partial learning',model.episodes===0 && model.updates===0);
  });
  await test('Engine failures unlock controls without learning', async () => {
    const model=new ChessLearning.ReinforcementModel(),session=new TrainingSession(new ChessGame(),model,{load:async()=>{throw new Error('test failure');}});
    try { await session.run(); } catch {}
    check('unlocked',!session.running && model.episodes===0 && session.message==='test failure');
  });

  const chartFixture = document.createElement('div'); chartFixture.style.width = '360px'; document.body.append(chartFixture);
  const chart = new RewardChart(chartFixture);
  await test('Reward plot has an honest empty state without invented points', () => {
    chart.update([]); check('empty state',!chart.empty.hidden && chart.svg.hasAttribute('hidden') && chart.details.hidden);
    check('no points',chart.svg.querySelectorAll('circle').length === 0);
  });
  await test('A single zero-reward game plots at its actual game number', () => {
    chart.update([{episode:57,reward:0}]);
    check('one visible point',!chart.svg.hasAttribute('hidden') && chart.svg.getBoundingClientRect().height > 0 && chart.svg.querySelectorAll('.reward-point').length === 1);
    check('actual episode',chart.readout.textContent.includes('Game 57') && chart.table.rows[0].cells[0].textContent === '57');
    check('finite geometry',!chart.svg.innerHTML.includes('NaN') && !chart.svg.innerHTML.includes('Infinity'));
    check('axis labels',chart.svg.textContent.includes('Games played') && chart.svg.textContent.includes('Total reward'));
  });
  await test('Reward plot preserves negative and positive values and shows a zero reference', () => {
    chart.update([{episode:9,reward:-12},{episode:10,reward:2},{episode:11,reward:-4}]);
    const dots = chart.svg.querySelectorAll('.reward-point');
    check('three samples',dots.length === 3);
    check('correct vertical order',Number(dots[0].getAttribute('cy')) > Number(dots[2].getAttribute('cy')) && Number(dots[2].getAttribute('cy')) > Number(dots[1].getAttribute('cy')));
    check('zero reference',chart.svg.querySelectorAll('.reward-zero').length === 1);
    dots[0].dispatchEvent(new Event('focus')); check('inspect reward',chart.readout.textContent.includes('Game 9') && chart.readout.textContent.includes('-12'));
  });
  await test('Plot uses saved game numbers for the most recent 100 completed games', () => {
    chart.update(Array.from({length:105},(_,i) => ({episode:i+101,reward:i%8-4})));
    check('100 points',chart.svg.querySelectorAll('.reward-point').length === 100);
    check('actual saved window',chart.table.rows[0].cells[0].textContent === '106' && chart.table.rows[99].cells[0].textContent === '205');
  });
  await test('Chart updates from completed-game rewards and restores from a checkpoint', () => {
    const model = new ChessLearning.ReinforcementModel(), gradient = model.weights.map(() => 0);
    model.learn([{gradient,reward:-1.5},{gradient,reward:0.2}],{outcome:'loss',retained:0.5});
    chart.update(model.recent); check('total game reward',chart.rows.length === 1 && near(chart.rows[0].reward,-1.3));
    const unchanged = chart.svg.querySelector('.reward-point'); chart.update(model.recent);
    check('no redraw during a game',chart.svg.querySelector('.reward-point') === unchanged);
    model.learn([{gradient,reward:2}],{outcome:'win',retained:1}); chart.update(model.recent);
    check('second completed game',chart.rows.length === 2 && chart.rows[1].episode === 2);
    const restored = ChessLearning.ReinforcementModel.load(JSON.parse(JSON.stringify(model.export())));
    chart.update([]); chart.update(restored.recent);
    check('checkpoint restores plot',chart.rows.length === 2 && near(chart.rows[0].reward,-1.3) && chart.rows[1].reward === 2);
  });
  chart.destroy(); chartFixture.remove();

  if (new URLSearchParams(location.search).has('stockfish')) {
    const engine = new StockfishClient();
    try {
      await test('A 1000 Elo request uses Stockfish’s supported minimum without mislabeling its rating', async () => {
        const commands = [], command = engine.command.bind(engine);
        engine.command = (lines, until, timeout) => { commands.push(...lines); return command(lines, until, timeout); };
        await engine.load(); check('engine',engine.ready && engine.requestedElo === 1000 && engine.minimumElo === 1320 && engine.elo === 1320 && engine.name.includes('Stockfish'));
        check('valid UCI strength',commands.includes('setoption name UCI_LimitStrength value true') && commands.includes('setoption name UCI_Elo value 1320'));
        check('no unsupported rating sent',!commands.includes('setoption name UCI_Elo value 1000'));
        const metadata = new ChessLearning.ReinforcementModel().export().opponent;
        check('accurate checkpoint metadata',metadata.elo === engine.elo && metadata.requestedElo === engine.requestedElo);
      });
      await test('Two real Stockfish games alternate sides, finish, and update policy weights', async () => {
        const g = new ChessGame(), model = new ChessLearning.ReinforcementModel(), colors = new Set();
        const session = new TrainingSession(g,model,engine,() => colors.add(session.learnerColor));
        const result = await session.run({episodes:2,milliseconds:1,maxPlies:20});
        check('completed',result.completed === 2 && model.episodes === 2); check('alternate',colors.size === 2);
        check('weights learned',model.weights.some(w => w !== 0) && model.weights.every(Number.isFinite));
        check('usable checkpoint',ChessLearning.ReinforcementModel.load(model.export()).episodes === 2);
      });
      await test('Watch game leaves the saved model unchanged', async () => {
        const model = new ChessLearning.ReinforcementModel(), original = JSON.stringify(model.export());
        const session = new TrainingSession(new ChessGame(),model,engine);
        await session.run({episodes:1,training:false,milliseconds:50,maxPlies:4});
        check('unchanged',JSON.stringify(model.export()) === original);
      });
    } finally { engine.close(); }
  }
  const passed = results.filter(row => row.passed).length;
  document.getElementById('summary').textContent = `${passed}/${results.length} passed`;
  globalThis.testResults = { passed, failed: results.length-passed, results };
})();
