/* Local two-player chess rules. No engine, network, or computer opponent. */
(() => {
  const FILES = 'abcdefgh';
  const other = color => color === 'w' ? 'b' : 'w';
  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const squareName = index => FILES[index % 8] + (8 - Math.floor(index / 8));

  class ChessGame {
    constructor() { this.reset(); }
    reset() {
      this.board = ['br','bn','bb','bq','bk','bb','bn','br', ...Array(8).fill('bp'), ...Array(32).fill(null), ...Array(8).fill('wp'), 'wr','wn','wb','wq','wk','wb','wn','wr'];
      this.turn = 'w';
      this.castling = { w: { k: true, q: true }, b: { k: true, q: true } };
      this.enPassant = null;
      this.history = [];
      this.snapshots = [];
      this.lastMove = null;
      this.halfmoveClock = 0;
      this.fullmoveNumber = 1;
    }
    snapshot() {
      return { board: [...this.board], turn: this.turn, castling: structuredClone(this.castling), enPassant: this.enPassant, lastMove: this.lastMove && { ...this.lastMove }, halfmoveClock: this.halfmoveClock, fullmoveNumber: this.fullmoveNumber, historyLength: this.history.length };
    }
    restore(state) {
      this.board = [...state.board];
      this.turn = state.turn;
      this.castling = structuredClone(state.castling);
      this.enPassant = state.enPassant;
      this.lastMove = state.lastMove && { ...state.lastMove };
      this.halfmoveClock = state.halfmoveClock;
      this.fullmoveNumber = state.fullmoveNumber;
    }
    fen() {
      const rows = [];
      for (let r = 0; r < 8; r++) {
        let row = '', empty = 0;
        for (let c = 0; c < 8; c++) {
          const piece = this.board[r * 8 + c];
          if (!piece) { empty++; continue; }
          if (empty) { row += empty; empty = 0; }
          row += piece[0] === 'w' ? piece[1].toUpperCase() : piece[1];
        }
        rows.push(row + (empty || ''));
      }
      const rights = (this.castling.w.k ? 'K' : '') + (this.castling.w.q ? 'Q' : '') + (this.castling.b.k ? 'k' : '') + (this.castling.b.q ? 'q' : '');
      return `${rows.join('/')} ${this.turn} ${rights || '-'} ${this.enPassant === null ? '-' : squareName(this.enPassant)} ${this.halfmoveClock} ${this.fullmoveNumber}`;
    }
    positionKey() {
      const fields = this.fen().split(' ').slice(0, 4);
      if (this.enPassant !== null && !this.board.some((p, i) => p === this.turn + 'p' && this.legalMoves(i).some(m => m.enPassant))) fields[3] = '-';
      return fields.join(' ');
    }
    attacked(index, byColor) {
      const r = Math.floor(index / 8), c = index % 8;
      for (let from = 0; from < 64; from++) {
        const p = this.board[from];
        if (!p || p[0] !== byColor) continue;
        const fr = Math.floor(from / 8), fc = from % 8, dr = r - fr, dc = c - fc;
        if (p[1] === 'p' && dr === (byColor === 'w' ? -1 : 1) && Math.abs(dc) === 1) return true;
        if (p[1] === 'n' && Math.abs(dr) * Math.abs(dc) === 2) return true;
        if (p[1] === 'k' && Math.max(Math.abs(dr), Math.abs(dc)) === 1) return true;
        const diagonal = Math.abs(dr) === Math.abs(dc) && dr !== 0;
        const straight = (dr === 0) !== (dc === 0);
        if (!((p[1] === 'b' && diagonal) || (p[1] === 'r' && straight) || (p[1] === 'q' && (diagonal || straight)))) continue;
        const sr = Math.sign(dr), sc = Math.sign(dc);
        let blocked = false;
        for (let rr = fr + sr, cc = fc + sc; rr !== r || cc !== c; rr += sr, cc += sc) {
          if (this.board[rr * 8 + cc]) { blocked = true; break; }
        }
        if (!blocked) return true;
      }
      return false;
    }
    inCheck(color = this.turn) {
      const king = this.board.indexOf(color + 'k');
      return king < 0 || this.attacked(king, other(color));
    }
    pseudoMoves(from) {
      const p = this.board[from];
      if (!p) return [];
      const color = p[0], type = p[1], r = Math.floor(from / 8), c = from % 8, moves = [];
      const add = (rr, cc, extra = {}) => {
        if (!inside(rr, cc)) return false;
        const to = rr * 8 + cc, target = this.board[to];
        if (target && (target[0] === color || target[1] === 'k')) return false;
        moves.push({ from, to, ...extra });
        return !target;
      };
      if (type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        if (inside(r + dir, c) && !this.board[(r + dir) * 8 + c]) {
          add(r + dir, c);
          if (r === (color === 'w' ? 6 : 1) && !this.board[(r + 2 * dir) * 8 + c]) add(r + 2 * dir, c);
        }
        for (const dc of [-1, 1]) {
          if (!inside(r + dir, c + dc)) continue;
          const to = (r + dir) * 8 + c + dc;
          if (this.board[to] && this.board[to][0] !== color) add(r + dir, c + dc);
          else if (to === this.enPassant && this.board[r * 8 + c + dc] === other(color) + 'p') add(r + dir, c + dc, { enPassant: true });
        }
      } else if (type === 'n') {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) add(r + dr, c + dc);
      } else if (type === 'k') {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) add(r + dr, c + dc);
        const home = color === 'w' ? 60 : 4;
        if (from === home && !this.inCheck(color)) {
          for (const side of ['k', 'q']) {
            const dir = side === 'k' ? 1 : -1, rook = home + (side === 'k' ? 3 : -4);
            const empty = side === 'k' ? [1,2] : [-1,-2,-3];
            if (this.castling[color][side] && this.board[rook] === color + 'r' && empty.every(d => !this.board[home + d]) && !this.attacked(home + dir, other(color)) && !this.attacked(home + 2 * dir, other(color))) moves.push({ from, to: home + 2 * dir, castle: side });
          }
        }
      } else {
        const directions = [];
        if (type === 'r' || type === 'q') directions.push([-1,0],[1,0],[0,-1],[0,1]);
        if (type === 'b' || type === 'q') directions.push([-1,-1],[-1,1],[1,-1],[1,1]);
        for (const [dr, dc] of directions) for (let step = 1; step < 8; step++) if (!add(r + dr * step, c + dc * step)) break;
      }
      return moves;
    }
    apply(move, promotion = 'q') {
      const piece = this.board[move.from], color = piece[0];
      let captured = this.board[move.to];
      this.board[move.to] = piece;
      this.board[move.from] = null;
      if (move.enPassant) { const index = move.to + (color === 'w' ? 8 : -8); captured = this.board[index]; this.board[index] = null; }
      if (move.castle) {
        const rookFrom = move.from + (move.castle === 'k' ? 3 : -4), rookTo = move.from + (move.castle === 'k' ? 1 : -1);
        this.board[rookTo] = this.board[rookFrom]; this.board[rookFrom] = null;
      }
      if (piece[1] === 'p' && (move.to < 8 || move.to >= 56)) this.board[move.to] = color + promotion;
      if (piece[1] === 'k') this.castling[color] = { k: false, q: false };
      for (const [rook, owner, side] of [[0,'b','q'],[7,'b','k'],[56,'w','q'],[63,'w','k']]) if (move.from === rook || move.to === rook) this.castling[owner][side] = false;
      this.enPassant = piece[1] === 'p' && Math.abs(move.to - move.from) === 16 ? (move.to + move.from) / 2 : null;
      this.halfmoveClock = piece[1] === 'p' || captured ? 0 : this.halfmoveClock + 1;
      if (color === 'b') this.fullmoveNumber++;
      this.lastMove = { from: move.from, to: move.to };
      this.turn = other(color);
      return captured;
    }
    legalMoves(from) {
      if (!this.board[from] || this.board[from][0] !== this.turn) return [];
      const state = this.snapshot(), color = this.turn;
      return this.pseudoMoves(from).filter(move => {
        this.apply(move);
        const legal = !this.inCheck(color);
        this.restore(state);
        return legal;
      });
    }
    allMoves() { return this.board.flatMap((p, i) => p && p[0] === this.turn ? this.legalMoves(i) : []); }
    status() {
      const check = this.inCheck();
      if (!this.allMoves().length) return check ? 'checkmate' : 'stalemate';
      return check ? 'check' : 'playing';
    }
    move(from, to, promotion = 'q') {
      if (!['q','r','b','n'].includes(promotion)) return false;
      const move = this.legalMoves(from).find(m => m.to === to);
      if (!move) return false;
      const piece = this.board[from], color = this.turn;
      const promotionMove = piece[1] === 'p' && (to < 8 || to >= 56);
      let disambiguation = '';
      if (!['p','k'].includes(piece[1])) {
        const candidates = this.board.flatMap((p, i) => i !== from && p === piece && this.legalMoves(i).some(m => m.to === to) ? [i] : []);
        if (candidates.length) disambiguation = !candidates.some(i => i % 8 === from % 8) ? FILES[from % 8] : !candidates.some(i => Math.floor(i / 8) === Math.floor(from / 8)) ? String(8 - Math.floor(from / 8)) : squareName(from);
      }
      this.snapshots.push(this.snapshot());
      const captured = this.apply(move, promotion);
      let notation = move.castle ? (move.castle === 'k' ? 'O-O' : 'O-O-O') : (piece[1] === 'p' ? (captured ? FILES[from % 8] : '') : piece[1].toUpperCase()) + disambiguation + (captured ? 'x' : '') + squareName(to) + (promotionMove ? '=' + promotion.toUpperCase() : '');
      const status = this.status();
      if (status === 'checkmate') notation += '#';
      else if (status === 'check') notation += '+';
      this.history.push({ from, to, color, piece, captured, promotion: promotionMove ? promotion : null, notation });
      return true;
    }
    undo() {
      if (!this.snapshots.length) return false;
      this.restore(this.snapshots.pop());
      this.history.pop();
      return true;
    }
  }
  globalThis.ChessGame = ChessGame;
})();
