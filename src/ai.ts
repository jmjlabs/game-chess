import type { ChessEngine } from "./chess-engine";
import type { Move, PieceType, SearchResult } from "./types";

const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

/**
 * Centipawn Piece-Square Tables (from White's perspective, index 0 = a8 .. 63 = h1).
 * Rewards central pawn control, early minor piece development, and castled king safety.
 */
const PAWN_PST: ReadonlyArray<number> = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 25, 25, 10,  5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const KNIGHT_PST: ReadonlyArray<number> = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const BISHOP_PST: ReadonlyArray<number> = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5, 10, 10,  5,  0,-10,
  -10,  5,  5, 10, 10,  5,  5,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  5,  0,  0,  0,  0,  5,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const ROOK_PST: ReadonlyArray<number> = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  5,  5,  0,  0,  0,
];

const KING_MID_PST: ReadonlyArray<number> = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20,
];

function pstBonus(type: PieceType, sq: number, isWhite: boolean): number {
  const lookupSq = isWhite ? sq : (7 - Math.floor(sq / 8)) * 8 + (sq % 8);
  switch (type) {
    case "p":
      return PAWN_PST[lookupSq] ?? 0;
    case "n":
      return KNIGHT_PST[lookupSq] ?? 0;
    case "b":
      return BISHOP_PST[lookupSq] ?? 0;
    case "r":
      return ROOK_PST[lookupSq] ?? 0;
    case "q":
      return ((BISHOP_PST[lookupSq] ?? 0) + (ROOK_PST[lookupSq] ?? 0)) >> 1;
    case "k":
      return KING_MID_PST[lookupSq] ?? 0;
  }
}

/** Static evaluation from active side-to-move's perspective (Negamax convention) */
export function evaluatePosition(engine: ChessEngine): number {
  const board = engine.getBoard();
  let whiteScore = 0;

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p) continue;
    const val = PIECE_VALUES[p.type] + pstBonus(p.type, sq, p.color === "w");
    whiteScore += p.color === "w" ? val : -val;
  }

  return engine.getTurn() === "w" ? whiteScore : -whiteScore;
}

/** MVV-LVA (Most Valuable Victim - Least Valuable Aggressor) move ordering heuristic */
function scoreMoveOrder(m: Move): number {
  let score = 0;
  if (m.captured) {
    score += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece];
  }
  if (m.promotion) {
    score += PIECE_VALUES[m.promotion];
  }
  if (m.isCastleKingside || m.isCastleQueenside) {
    score += 60;
  }
  return score;
}

function orderMoves(moves: Move[]): Move[] {
  return moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));
}

const MATE_SCORE = 90000;

/**
 * Negamax search with Alpha-Beta pruning and MVV-LVA move ordering.
 */
export function findBestMove(engine: ChessEngine, maxDepth: number): SearchResult {
  const depth = Math.max(1, Math.min(5, maxDepth));
  let nodes = 0;

  function negamax(remDepth: number, alpha: number, beta: number, ply: number): number {
    nodes += 1;
    const legal = engine.generateLegalMoves();

    if (legal.length === 0) {
      if (engine.isInCheck()) {
        // Prefer faster checkmates (higher score at smaller ply)
        return -MATE_SCORE + ply;
      }
      return 0; // Stalemate
    }

    if (remDepth === 0) {
      return evaluatePosition(engine);
    }

    orderMoves(legal);
    let best = -Infinity;

    for (const move of legal) {
      engine.makeGeneratedMoveFast(move);
      const val = -negamax(remDepth - 1, -beta, -alpha, ply + 1);
      engine.undoMove(false);

      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) {
        break; // Beta cutoff
      }
    }

    return best;
  }

  const rootMoves = orderMoves(engine.generateLegalMoves());
  if (rootMoves.length === 0) {
    return { bestMove: null, scoreCp: 0, nodesEvaluated: 0 };
  }

  let bestMove = rootMoves[0]!;
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const move of rootMoves) {
    engine.makeGeneratedMoveFast(move);
    const val = -negamax(depth - 1, -beta, -alpha, 1);
    engine.undoMove(false);

    if (val > bestScore) {
      bestScore = val;
      bestMove = move;
    }
    if (val > alpha) {
      alpha = val;
    }
  }

  return {
    bestMove,
    scoreCp: bestScore,
    nodesEvaluated: nodes,
  };
}
