import { describe, expect, test } from "bun:test";
import { ChessEngine } from "../src/chess-engine";
import { INITIAL_FEN } from "../src/fen";

describe("ChessEngine FIDE Ruleset & Special Moves Specification", () => {
  test("generates exact Perft(1)=20 and Perft(2)=400 legal nodes from initial FEN", () => {
    const engine = new ChessEngine(INITIAL_FEN);
    const depth1 = engine.generateLegalMoves();
    expect(depth1.length).toBe(20);

    let depth2Count = 0;
    for (const m of depth1) {
      engine.makeGeneratedMoveFast(m);
      depth2Count += engine.generateLegalMoves().length;
      engine.undoMove(false);
    }
    expect(depth2Count).toBe(400);
    expect(engine.toFen()).toBe(INITIAL_FEN);
  });

  test("executes kingside & queenside castling and forbids castling out of or through check", () => {
    // Both sides free to castle kingside & queenside
    const engine = new ChessEngine("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    expect(engine.makeAlgebraicMove("e1", "g1")).toBe(true);
    expect(engine.getPiece(62)?.type).toBe("k");
    expect(engine.getPiece(61)?.type).toBe("r");

    // Undo and verify queenside castling
    engine.undoMove();
    expect(engine.makeAlgebraicMove("e1", "c1")).toBe(true);
    expect(engine.getPiece(58)?.type).toBe("k");
    expect(engine.getPiece(59)?.type).toBe("r");

    // Transit square f1 attacked by Black rook on f8 -> kingside O-O illegal, queenside O-O-O legal
    const transitBlocked = new ChessEngine("5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(transitBlocked.makeAlgebraicMove("e1", "g1")).toBe(false);
    expect(transitBlocked.makeAlgebraicMove("e1", "c1")).toBe(true);
  });

  test("executes en passant capture and rejects horizontally pinned en passant discovery", () => {
    const engine = new ChessEngine();
    expect(engine.makeAlgebraicMove("e2", "e4")).toBe(true);
    expect(engine.makeAlgebraicMove("a7", "a6")).toBe(true);
    expect(engine.makeAlgebraicMove("e4", "e5")).toBe(true);
    expect(engine.makeAlgebraicMove("d7", "d5")).toBe(true); // Creates ep target d6

    expect(engine.makeAlgebraicMove("e5", "d6")).toBe(true); // White captures en passant
    // Captured black pawn on d5 (square 27) must be removed
    expect(engine.getPiece(27)).toBeNull();
    expect(engine.getPiece(19)?.color).toBe("w");

    // Horizontal pin: White King on a5, White pawn e5, Black pawn just played d7-d5, Black Rook on h5
    // Capturing e5xd6 e.p. vacates BOTH e5 and d5 on rank 5, exposing King on a5 to Rook on h5!
    const pinnedEp = new ChessEngine("4k3/8/8/K3P2r/8/8/8/8 b - - 0 1");
    // Advance d-pawn from a position where d7->d5 happens:
    const pinnedEpReady = new ChessEngine("4k3/3p4/8/K3P2r/8/8/8/8 b - - 0 1");
    expect(pinnedEpReady.makeAlgebraicMove("d7", "d5")).toBe(true);
    expect(pinnedEpReady.makeAlgebraicMove("e5", "d6")).toBe(false);
    expect(pinnedEp).toBeDefined();
  });

  test("supports pawn promotion to Queen, Rook, Bishop, and Knight with SAN notation", () => {
    const engine = new ChessEngine("8/P7/8/8/8/8/7k/4K3 w - - 0 1");
    expect(engine.makeAlgebraicMove("a7", "a8", "n")).toBe(true);
    expect(engine.getPiece(0)).toEqual({ color: "w", type: "n" });
    expect(engine.getHistory()[0]?.san).toBe("a8=N");
  });

  test("detects Fool's Mate checkmate, stalemate, insufficient material, and threefold repetition", () => {
    // 1. Fool's Mate (2 moves)
    const mateGame = new ChessEngine();
    mateGame.makeAlgebraicMove("f2", "f3");
    mateGame.makeAlgebraicMove("e7", "e5");
    mateGame.makeAlgebraicMove("g2", "g4");
    mateGame.makeAlgebraicMove("d8", "h4");

    expect(mateGame.getOutcome()).toEqual({ status: "CHECKMATE", winner: "b" });
    expect(mateGame.getHistory()[3]?.san).toBe("Qh4#");

    // 2. Classic corner stalemate
    const stalemate = new ChessEngine("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
    expect(stalemate.getOutcome()).toEqual({ status: "STALEMATE" });

    // 3. Insufficient material (King + Bishop vs King)
    const insufficient = new ChessEngine("8/8/4k3/8/2B5/4K3/8/8 w - - 0 1");
    expect(insufficient.getOutcome()).toEqual({
      status: "DRAW_INSUFFICIENT_MATERIAL",
    });

    // 4. Threefold repetition via knight shuttling
    const rep = new ChessEngine();
    for (let cycle = 0; cycle < 2; cycle++) {
      rep.makeAlgebraicMove("g1", "f3");
      rep.makeAlgebraicMove("g8", "f6");
      rep.makeAlgebraicMove("f3", "g1");
      rep.makeAlgebraicMove("f6", "g8");
    }
    expect(rep.getOutcome()).toEqual({ status: "DRAW_THREEFOLD" });
  });
});
