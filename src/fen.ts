import type { CastlingRights, Color, Piece, PieceType } from "./types";

export const INITIAL_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export interface ParsedFen {
  board: Array<Piece | null>;
  turn: Color;
  castling: CastlingRights;
  enPassantSquare: number | null;
  halfMoveClock: number;
  fullMoveNumber: number;
}

export function squareToAlgebraic(sq: number): string {
  const file = sq % 8;
  const rank = 8 - Math.floor(sq / 8);
  return `${String.fromCharCode(97 + file)}${rank}`;
}

export function algebraicToSquare(alg: string): number {
  if (alg.length !== 2) {
    throw new Error(`Invalid algebraic square: ${alg}`);
  }
  const file = alg.charCodeAt(0) - 97;
  const rank = Number.parseInt(alg[1]!, 10);
  if (file < 0 || file > 7 || rank < 1 || rank > 8 || Number.isNaN(rank)) {
    throw new Error(`Out-of-range algebraic square: ${alg}`);
  }
  return (8 - rank) * 8 + file;
}

export function parseFen(fen: string): ParsedFen {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) {
    throw new Error(`Malformed FEN string: ${fen}`);
  }

  const [placement, turnRaw, castlingRaw, epRaw, halfRaw, fullRaw] = parts;
  const ranks = placement!.split("/");
  if (ranks.length !== 8) {
    throw new Error(`FEN must contain 8 ranks: ${fen}`);
  }

  const board = new Array<Piece | null>(64).fill(null);
  let idx = 0;

  for (const rankStr of ranks) {
    let fileCount = 0;
    for (const ch of rankStr) {
      if (ch >= "1" && ch <= "8") {
        const skip = Number.parseInt(ch, 10);
        idx += skip;
        fileCount += skip;
      } else {
        const lower = ch.toLowerCase();
        if (!["p", "n", "b", "r", "q", "k"].includes(lower)) {
          throw new Error(`Invalid FEN piece token '${ch}'`);
        }
        const color: Color = ch === ch.toUpperCase() ? "w" : "b";
        board[idx++] = { color, type: lower as PieceType };
        fileCount += 1;
      }
    }
    if (fileCount !== 8) {
      throw new Error(`Rank width mismatch in FEN: ${rankStr}`);
    }
  }

  if (turnRaw !== "w" && turnRaw !== "b") {
    throw new Error(`Invalid active color in FEN: ${turnRaw}`);
  }

  const castling: CastlingRights = {
    wK: castlingRaw!.includes("K"),
    wQ: castlingRaw!.includes("Q"),
    bK: castlingRaw!.includes("k"),
    bQ: castlingRaw!.includes("q"),
  };

  const enPassantSquare =
    epRaw && epRaw !== "-" ? algebraicToSquare(epRaw) : null;

  const halfMoveClock = halfRaw ? Math.max(0, Number.parseInt(halfRaw, 10) || 0) : 0;
  const fullMoveNumber = fullRaw ? Math.max(1, Number.parseInt(fullRaw, 10) || 1) : 1;

  return {
    board,
    turn: turnRaw,
    castling,
    enPassantSquare,
    halfMoveClock,
    fullMoveNumber,
  };
}

export function serializeFen(state: ParsedFen): string {
  const rankStrings: string[] = [];

  for (let r = 0; r < 8; r++) {
    let emptyRun = 0;
    let line = "";
    for (let f = 0; f < 8; f++) {
      const p = state.board[r * 8 + f];
      if (!p) {
        emptyRun += 1;
      } else {
        if (emptyRun > 0) {
          line += String(emptyRun);
          emptyRun = 0;
        }
        line += p.color === "w" ? p.type.toUpperCase() : p.type;
      }
    }
    if (emptyRun > 0) {
      line += String(emptyRun);
    }
    rankStrings.push(line);
  }

  let castleStr = "";
  if (state.castling.wK) castleStr += "K";
  if (state.castling.wQ) castleStr += "Q";
  if (state.castling.bK) castleStr += "k";
  if (state.castling.bQ) castleStr += "q";
  if (!castleStr) castleStr = "-";

  const epStr =
    state.enPassantSquare !== null ? squareToAlgebraic(state.enPassantSquare) : "-";

  return `${rankStrings.join("/")} ${state.turn} ${castleStr} ${epStr} ${state.halfMoveClock} ${state.fullMoveNumber}`;
}

/** Position identity key (first 4 FEN fields) for threefold repetition detection */
export function computePositionKey(state: ParsedFen): string {
  const full = serializeFen(state);
  return full.split(" ").slice(0, 4).join(" ");
}
