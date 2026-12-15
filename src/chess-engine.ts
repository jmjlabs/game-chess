import {
  INITIAL_FEN,
  algebraicToSquare,
  computePositionKey,
  parseFen,
  serializeFen,
  squareToAlgebraic,
} from "./fen";
import type {
  CastlingRights,
  Color,
  GameOutcome,
  Move,
  Piece,
  PromotionPiece,
  UndoRecord,
} from "./types";

const KNIGHT_DELTAS: ReadonlyArray<[number, number]> = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_DELTAS: ReadonlyArray<[number, number]> = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

const BISHOP_DIRS: ReadonlyArray<[number, number]> = [
  [-1, -1], [-1, 1], [1, -1], [1, 1],
];

const ROOK_DIRS: ReadonlyArray<[number, number]> = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
];

const PROMO_CHOICES: ReadonlyArray<PromotionPiece> = ["q", "r", "b", "n"];

export function oppositeColor(c: Color): Color {
  return c === "w" ? "b" : "w";
}

export class ChessEngine {
  private board: Array<Piece | null> = new Array<Piece | null>(64).fill(null);
  private turn: Color = "w";
  private castling: CastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  private enPassantSquare: number | null = null;
  private halfMoveClock = 0;
  private fullMoveNumber = 1;

  private history: UndoRecord[] = [];
  private repetitionCounts = new Map<string, number>();

  constructor(fen: string = INITIAL_FEN) {
    this.loadFen(fen);
  }

  public loadFen(fen: string = INITIAL_FEN): void {
    const parsed = parseFen(fen);
    this.board = parsed.board;
    this.turn = parsed.turn;
    this.castling = { ...parsed.castling };
    this.enPassantSquare = parsed.enPassantSquare;
    this.halfMoveClock = parsed.halfMoveClock;
    this.fullMoveNumber = parsed.fullMoveNumber;
    this.history = [];
    this.repetitionCounts.clear();
    this.incrementRepetition(this.currentPositionKey());
  }

  public toFen(): string {
    return serializeFen({
      board: this.board,
      turn: this.turn,
      castling: this.castling,
      enPassantSquare: this.enPassantSquare,
      halfMoveClock: this.halfMoveClock,
      fullMoveNumber: this.fullMoveNumber,
    });
  }

  public getTurn(): Color {
    return this.turn;
  }

  public getPiece(sq: number): Piece | null {
    return this.board[sq] ?? null;
  }

  public getBoard(): ReadonlyArray<Piece | null> {
    return this.board;
  }

  public getHistory(): ReadonlyArray<UndoRecord> {
    return this.history;
  }

  public findKingSquare(color: Color): number {
    for (let sq = 0; sq < 64; sq++) {
      const p = this.board[sq];
      if (p && p.color === color && p.type === "k") {
        return sq;
      }
    }
    return -1;
  }

  /**
   * Returns true if `square` is attacked by any piece of color `byColor`.
   */
  public isSquareAttacked(square: number, byColor: Color): boolean {
    const r = Math.floor(square / 8);
    const f = square % 8;

    // 1. Pawn attacks
    const pawnSourceRank = byColor === "w" ? r + 1 : r - 1;
    if (pawnSourceRank >= 0 && pawnSourceRank < 8) {
      for (const df of [-1, 1]) {
        const pf = f + df;
        if (pf >= 0 && pf < 8) {
          const p = this.board[pawnSourceRank * 8 + pf];
          if (p && p.color === byColor && p.type === "p") return true;
        }
      }
    }

    // 2. Knight attacks
    for (const [dr, df] of KNIGHT_DELTAS) {
      const nr = r + dr;
      const nf = f + df;
      if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
        const p = this.board[nr * 8 + nf];
        if (p && p.color === byColor && p.type === "n") return true;
      }
    }

    // 3. King adjacency
    for (const [dr, df] of KING_DELTAS) {
      const nr = r + dr;
      const nf = f + df;
      if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
        const p = this.board[nr * 8 + nf];
        if (p && p.color === byColor && p.type === "k") return true;
      }
    }

    // 4. Diagonal sliders (Bishop / Queen)
    for (const [dr, df] of BISHOP_DIRS) {
      let nr = r + dr;
      let nf = f + df;
      while (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
        const p = this.board[nr * 8 + nf];
        if (p) {
          if (p.color === byColor && (p.type === "b" || p.type === "q")) {
            return true;
          }
          break;
        }
        nr += dr;
        nf += df;
      }
    }

    // 5. Orthogonal sliders (Rook / Queen)
    for (const [dr, df] of ROOK_DIRS) {
      let nr = r + dr;
      let nf = f + df;
      while (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
        const p = this.board[nr * 8 + nf];
        if (p) {
          if (p.color === byColor && (p.type === "r" || p.type === "q")) {
            return true;
          }
          break;
        }
        nr += dr;
        nf += df;
      }
    }

    return false;
  }

  public isInCheck(color: Color = this.turn): boolean {
    const kingSq = this.findKingSquare(color);
    if (kingSq === -1) return false;
    return this.isSquareAttacked(kingSq, oppositeColor(color));
  }

  /**
   * Generates all strictly legal moves for the active player, filtering out any
   * pseudo-legal move that leaves or places the friendly King in check (including
   * horizontal double-pawn discovery pins during en passant).
   */
  public generateLegalMoves(fromSquareFilter?: number): Move[] {
    const pseudo = this.generatePseudoLegalMoves(fromSquareFilter);
    const legal: Move[] = [];
    const mover = this.turn;

    for (const move of pseudo) {
      this.applyMoveRaw(move);
      const kingSafe = !this.isInCheck(mover);
      this.revertMoveRaw(move);
      if (kingSafe) {
        legal.push(move);
      }
    }

    return legal;
  }

  private generatePseudoLegalMoves(fromFilter?: number): Move[] {
    const moves: Move[] = [];
    const us = this.turn;
    const them = oppositeColor(us);

    const startSq = fromFilter !== undefined ? fromFilter : 0;
    const endSq = fromFilter !== undefined ? fromFilter + 1 : 64;

    for (let sq = startSq; sq < endSq; sq++) {
      const piece = this.board[sq];
      if (!piece || piece.color !== us) continue;

      const r = Math.floor(sq / 8);
      const f = sq % 8;

      switch (piece.type) {
        case "p": {
          const dir = us === "w" ? -1 : 1;
          const startRank = us === "w" ? 6 : 1;
          const promoRank = us === "w" ? 0 : 7;
          const oneStepR = r + dir;

          if (oneStepR >= 0 && oneStepR < 8) {
            const oneSq = oneStepR * 8 + f;
            if (!this.board[oneSq]) {
              if (oneStepR === promoRank) {
                for (const promo of PROMO_CHOICES) {
                  moves.push({ from: sq, to: oneSq, piece: "p", color: us, promotion: promo });
                }
              } else {
                moves.push({ from: sq, to: oneSq, piece: "p", color: us });
                if (r === startRank) {
                  const twoSq = (r + dir * 2) * 8 + f;
                  if (!this.board[twoSq]) {
                    moves.push({
                      from: sq,
                      to: twoSq,
                      piece: "p",
                      color: us,
                      isDoublePawnPush: true,
                    });
                  }
                }
              }
            }

            // Diagonal captures & En Passant
            for (const df of [-1, 1]) {
              const cf = f + df;
              if (cf < 0 || cf >= 8) continue;
              const targetSq = oneStepR * 8 + cf;
              const targetPiece = this.board[targetSq];

              if (targetPiece && targetPiece.color === them) {
                if (oneStepR === promoRank) {
                  for (const promo of PROMO_CHOICES) {
                    moves.push({
                      from: sq,
                      to: targetSq,
                      piece: "p",
                      color: us,
                      captured: targetPiece.type,
                      promotion: promo,
                    });
                  }
                } else {
                  moves.push({
                    from: sq,
                    to: targetSq,
                    piece: "p",
                    color: us,
                    captured: targetPiece.type,
                  });
                }
              } else if (this.enPassantSquare === targetSq) {
                moves.push({
                  from: sq,
                  to: targetSq,
                  piece: "p",
                  color: us,
                  captured: "p",
                  isEnPassant: true,
                });
              }
            }
          }
          break;
        }

        case "n": {
          for (const [dr, df] of KNIGHT_DELTAS) {
            const nr = r + dr;
            const nf = f + df;
            if (nr < 0 || nr >= 8 || nf < 0 || nf >= 8) continue;
            const to = nr * 8 + nf;
            const occ = this.board[to];
            if (!occ) {
              moves.push({ from: sq, to, piece: "n", color: us });
            } else if (occ.color === them) {
              moves.push({ from: sq, to, piece: "n", color: us, captured: occ.type });
            }
          }
          break;
        }

        case "b":
        case "r":
        case "q": {
          const dirs =
            piece.type === "b"
              ? BISHOP_DIRS
              : piece.type === "r"
                ? ROOK_DIRS
                : [...BISHOP_DIRS, ...ROOK_DIRS];

          for (const [dr, df] of dirs) {
            let nr = r + dr;
            let nf = f + df;
            while (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
              const to = nr * 8 + nf;
              const occ = this.board[to];
              if (!occ) {
                moves.push({ from: sq, to, piece: piece.type, color: us });
              } else {
                if (occ.color === them) {
                  moves.push({
                    from: sq,
                    to,
                    piece: piece.type,
                    color: us,
                    captured: occ.type,
                  });
                }
                break;
              }
              nr += dr;
              nf += df;
            }
          }
          break;
        }

        case "k": {
          for (const [dr, df] of KING_DELTAS) {
            const nr = r + dr;
            const nf = f + df;
            if (nr < 0 || nr >= 8 || nf < 0 || nf >= 8) continue;
            const to = nr * 8 + nf;
            const occ = this.board[to];
            if (!occ) {
              moves.push({ from: sq, to, piece: "k", color: us });
            } else if (occ.color === them) {
              moves.push({ from: sq, to, piece: "k", color: us, captured: occ.type });
            }
          }

          // Castling (forbidden out of check or through an attacked transit square)
          if (us === "w" && sq === 60 && !this.isSquareAttacked(60, them)) {
            if (
              this.castling.wK &&
              !this.board[61] &&
              !this.board[62] &&
              this.board[63]?.type === "r" &&
              this.board[63]?.color === "w" &&
              !this.isSquareAttacked(61, them)
            ) {
              moves.push({
                from: 60,
                to: 62,
                piece: "k",
                color: "w",
                isCastleKingside: true,
              });
            }
            if (
              this.castling.wQ &&
              !this.board[59] &&
              !this.board[58] &&
              !this.board[57] &&
              this.board[56]?.type === "r" &&
              this.board[56]?.color === "w" &&
              !this.isSquareAttacked(59, them)
            ) {
              moves.push({
                from: 60,
                to: 58,
                piece: "k",
                color: "w",
                isCastleQueenside: true,
              });
            }
          } else if (us === "b" && sq === 4 && !this.isSquareAttacked(4, them)) {
            if (
              this.castling.bK &&
              !this.board[5] &&
              !this.board[6] &&
              this.board[7]?.type === "r" &&
              this.board[7]?.color === "b" &&
              !this.isSquareAttacked(5, them)
            ) {
              moves.push({
                from: 4,
                to: 6,
                piece: "k",
                color: "b",
                isCastleKingside: true,
              });
            }
            if (
              this.castling.bQ &&
              !this.board[3] &&
              !this.board[2] &&
              !this.board[1] &&
              this.board[0]?.type === "r" &&
              this.board[0]?.color === "b" &&
              !this.isSquareAttacked(3, them)
            ) {
              moves.push({
                from: 4,
                to: 2,
                piece: "k",
                color: "b",
                isCastleQueenside: true,
              });
            }
          }
          break;
        }
      }
    }

    return moves;
  }

  /** Fast board-only mutation used inside legal move filtering */
  private applyMoveRaw(move: Move): void {
    const movingPiece = this.board[move.from]!;
    this.board[move.from] = null;

    if (move.isEnPassant) {
      const capRank = move.color === "w" ? Math.floor(move.to / 8) + 1 : Math.floor(move.to / 8) - 1;
      const capSq = capRank * 8 + (move.to % 8);
      this.board[capSq] = null;
    }

    if (move.isCastleKingside) {
      const rookFrom = move.color === "w" ? 63 : 7;
      const rookTo = move.color === "w" ? 61 : 5;
      this.board[rookTo] = this.board[rookFrom]!;
      this.board[rookFrom] = null;
    } else if (move.isCastleQueenside) {
      const rookFrom = move.color === "w" ? 56 : 0;
      const rookTo = move.color === "w" ? 59 : 3;
      this.board[rookTo] = this.board[rookFrom]!;
      this.board[rookFrom] = null;
    }

    this.board[move.to] = {
      color: move.color,
      type: move.promotion ?? movingPiece.type,
    };
  }

  private revertMoveRaw(move: Move): void {
    this.board[move.from] = { color: move.color, type: move.piece };

    if (move.isEnPassant) {
      this.board[move.to] = null;
      const capRank = move.color === "w" ? Math.floor(move.to / 8) + 1 : Math.floor(move.to / 8) - 1;
      const capSq = capRank * 8 + (move.to % 8);
      this.board[capSq] = { color: oppositeColor(move.color), type: "p" };
      return;
    }

    if (move.isCastleKingside) {
      const rookFrom = move.color === "w" ? 63 : 7;
      const rookTo = move.color === "w" ? 61 : 5;
      this.board[rookFrom] = this.board[rookTo]!;
      this.board[rookTo] = null;
      this.board[move.to] = null;
      return;
    }

    if (move.isCastleQueenside) {
      const rookFrom = move.color === "w" ? 56 : 0;
      const rookTo = move.color === "w" ? 59 : 3;
      this.board[rookFrom] = this.board[rookTo]!;
      this.board[rookTo] = null;
      this.board[move.to] = null;
      return;
    }

    this.board[move.to] = move.captured
      ? { color: oppositeColor(move.color), type: move.captured }
      : null;
  }

  /**
   * Commits a verified legal move, computing Standard Algebraic Notation (SAN),
   * updating castling rights, en passant target, clocks, and repetition table.
   */
  public makeMove(move: Move, computeSan = true): boolean {
    const legalMoves = this.generateLegalMoves(move.from);
    const matched = legalMoves.find(
      (m) => m.to === move.to && (m.promotion ?? undefined) === (move.promotion ?? undefined)
    );
    if (!matched) {
      return false;
    }

    const allLegalBefore = computeSan ? this.generateLegalMoves() : [];
    const posKeyBefore = this.currentPositionKey();
    const record: UndoRecord = {
      move: matched,
      san: "",
      prevCastling: { ...this.castling },
      prevEnPassantSquare: this.enPassantSquare,
      prevHalfMoveClock: this.halfMoveClock,
      prevFullMoveNumber: this.fullMoveNumber,
      positionKeyBefore: posKeyBefore,
    };

    this.applyMoveCommit(matched, record, computeSan ? allLegalBefore : null);
    return true;
  }

  /** Unchecked fast makeMove for search tree traversal using pre-generated legal moves */
  public makeGeneratedMoveFast(move: Move): UndoRecord {
    const record: UndoRecord = {
      move,
      san: "",
      prevCastling: { ...this.castling },
      prevEnPassantSquare: this.enPassantSquare,
      prevHalfMoveClock: this.halfMoveClock,
      prevFullMoveNumber: this.fullMoveNumber,
      positionKeyBefore: "",
    };
    this.applyMoveCommit(move, record, null, false);
    return record;
  }

  private applyMoveCommit(
    move: Move,
    record: UndoRecord,
    allLegalForSan: Move[] | null,
    trackRepetition = true
  ): void {
    this.applyMoveRaw(move);

    // Update castling rights on King or Rook departure/capture
    if (move.piece === "k") {
      if (move.color === "w") {
        this.castling.wK = false;
        this.castling.wQ = false;
      } else {
        this.castling.bK = false;
        this.castling.bQ = false;
      }
    }
    if (move.from === 63 || move.to === 63) this.castling.wK = false;
    if (move.from === 56 || move.to === 56) this.castling.wQ = false;
    if (move.from === 7 || move.to === 7) this.castling.bK = false;
    if (move.from === 0 || move.to === 0) this.castling.bQ = false;

    // En passant square
    if (move.isDoublePawnPush) {
      this.enPassantSquare = (move.from + move.to) / 2;
    } else {
      this.enPassantSquare = null;
    }

    // Clocks
    if (move.piece === "p" || move.captured) {
      this.halfMoveClock = 0;
    } else {
      this.halfMoveClock += 1;
    }
    if (move.color === "b") {
      this.fullMoveNumber += 1;
    }

    this.turn = oppositeColor(move.color);

    if (trackRepetition) {
      this.incrementRepetition(this.currentPositionKey());
    }

    if (allLegalForSan) {
      record.san = this.formatSan(move, allLegalForSan);
    }

    this.history.push(record);
  }

  public undoMove(trackRepetition = true): UndoRecord | null {
    const rec = this.history.pop();
    if (!rec) return null;

    if (trackRepetition) {
      const currentKey = this.currentPositionKey();
      const count = this.repetitionCounts.get(currentKey) ?? 0;
      if (count <= 1) {
        this.repetitionCounts.delete(currentKey);
      } else {
        this.repetitionCounts.set(currentKey, count - 1);
      }
    }

    this.turn = rec.move.color;
    this.castling = { ...rec.prevCastling };
    this.enPassantSquare = rec.prevEnPassantSquare;
    this.halfMoveClock = rec.prevHalfMoveClock;
    this.fullMoveNumber = rec.prevFullMoveNumber;
    this.revertMoveRaw(rec.move);

    return rec;
  }

  public makeAlgebraicMove(
    fromAlg: string,
    toAlg: string,
    promotion?: PromotionPiece
  ): boolean {
    const from = algebraicToSquare(fromAlg);
    const to = algebraicToSquare(toAlg);
    const piece = this.board[from];
    if (!piece) return false;
    return this.makeMove({
      from,
      to,
      piece: piece.type,
      color: piece.color,
      promotion,
    });
  }

  public getOutcome(): GameOutcome {
    const legal = this.generateLegalMoves();
    const inCheck = this.isInCheck(this.turn);

    if (legal.length === 0) {
      if (inCheck) {
        return { status: "CHECKMATE", winner: oppositeColor(this.turn) };
      }
      return { status: "STALEMATE" };
    }

    if (this.halfMoveClock >= 100) {
      return { status: "DRAW_FIFTY_MOVE" };
    }

    const posCount = this.repetitionCounts.get(this.currentPositionKey()) ?? 0;
    if (posCount >= 3) {
      return { status: "DRAW_THREEFOLD" };
    }

    if (this.hasInsufficientMaterial()) {
      return { status: "DRAW_INSUFFICIENT_MATERIAL" };
    }

    return { status: "ACTIVE", inCheck };
  }

  private hasInsufficientMaterial(): boolean {
    const minors: Array<{ color: Color; type: string; sq: number }> = [];
    for (let sq = 0; sq < 64; sq++) {
      const p = this.board[sq];
      if (!p || p.type === "k") continue;
      if (p.type === "p" || p.type === "r" || p.type === "q") {
        return false;
      }
      minors.push({ color: p.color, type: p.type, sq });
    }

    // K vs K, K+N vs K, K+B vs K
    if (minors.length <= 1) return true;

    // K+B vs K+B on same-colored bishop squares
    if (
      minors.length === 2 &&
      minors[0]!.type === "b" &&
      minors[1]!.type === "b" &&
      minors[0]!.color !== minors[1]!.color
    ) {
      const sqColor0 = (Math.floor(minors[0]!.sq / 8) + (minors[0]!.sq % 8)) % 2;
      const sqColor1 = (Math.floor(minors[1]!.sq / 8) + (minors[1]!.sq % 8)) % 2;
      return sqColor0 === sqColor1;
    }

    return false;
  }

  private formatSan(move: Move, siblingsBefore: Move[]): string {
    let san = "";
    if (move.isCastleKingside) {
      san = "O-O";
    } else if (move.isCastleQueenside) {
      san = "O-O-O";
    } else {
      const destAlg = squareToAlgebraic(move.to);
      if (move.piece === "p") {
        if (move.captured) {
          san += `${squareToAlgebraic(move.from)[0]}x`;
        }
        san += destAlg;
        if (move.promotion) {
          san += `=${move.promotion.toUpperCase()}`;
        }
      } else {
        san += move.piece.toUpperCase();
        const ambiguous = siblingsBefore.filter(
          (m) =>
            m.from !== move.from &&
            m.to === move.to &&
            m.piece === move.piece
        );
        if (ambiguous.length > 0) {
          const fromFile = move.from % 8;
          const fromRank = Math.floor(move.from / 8);
          const sameFile = ambiguous.some((m) => m.from % 8 === fromFile);
          const sameRank = ambiguous.some((m) => Math.floor(m.from / 8) === fromRank);
          const fromAlg = squareToAlgebraic(move.from);
          if (!sameFile) {
            san += fromAlg[0];
          } else if (!sameRank) {
            san += fromAlg[1];
          } else {
            san += fromAlg;
          }
        }
        if (move.captured) san += "x";
        san += destAlg;
      }
    }

    const nextLegal = this.generateLegalMoves();
    const inCheck = this.isInCheck(this.turn);
    if (inCheck) {
      san += nextLegal.length === 0 ? "#" : "+";
    }
    return san;
  }

  private currentPositionKey(): string {
    return computePositionKey({
      board: this.board,
      turn: this.turn,
      castling: this.castling,
      enPassantSquare: this.enPassantSquare,
      halfMoveClock: this.halfMoveClock,
      fullMoveNumber: this.fullMoveNumber,
    });
  }

  private incrementRepetition(key: string): void {
    this.repetitionCounts.set(key, (this.repetitionCounts.get(key) ?? 0) + 1);
  }
}
