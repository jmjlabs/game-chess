export type Color = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type PromotionPiece = "q" | "r" | "b" | "n";

export interface Piece {
  color: Color;
  type: PieceType;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface Move {
  from: number; // 0..63 (rank 8 col a = 0, rank 1 col h = 63)
  to: number; // 0..63
  piece: PieceType;
  color: Color;
  captured?: PieceType;
  promotion?: PromotionPiece;
  isEnPassant?: boolean;
  isCastleKingside?: boolean;
  isCastleQueenside?: boolean;
  isDoublePawnPush?: boolean;
}

export type GameOutcome =
  | { status: "ACTIVE"; inCheck: boolean }
  | { status: "CHECKMATE"; winner: Color }
  | { status: "STALEMATE" }
  | { status: "DRAW_FIFTY_MOVE" }
  | { status: "DRAW_THREEFOLD" }
  | { status: "DRAW_INSUFFICIENT_MATERIAL" };

export interface UndoRecord {
  move: Move;
  san: string;
  prevCastling: CastlingRights;
  prevEnPassantSquare: number | null;
  prevHalfMoveClock: number;
  prevFullMoveNumber: number;
  positionKeyBefore: string;
}

export interface SearchResult {
  bestMove: Move | null;
  scoreCp: number;
  nodesEvaluated: number;
}
