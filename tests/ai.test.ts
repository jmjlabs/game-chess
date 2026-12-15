import { describe, expect, test } from "bun:test";
import { findBestMove } from "../src/ai";
import { ChessEngine } from "../src/chess-engine";
import { squareToAlgebraic } from "../src/fen";

describe("Alpha-Beta Negamax Chess AI", () => {
  test("finds forced mate-in-1 immediately", () => {
    // White to move: Ra8# is back-rank checkmate against Black king on g8 trapped by f7,g7,h7 pawns
    const engine = new ChessEngine("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1");
    const result = findBestMove(engine, 2);
    expect(result.bestMove).not.toBeNull();
    expect(squareToAlgebraic(result.bestMove!.from)).toBe("a1");
    expect(squareToAlgebraic(result.bestMove!.to)).toBe("a8");

    engine.makeMove(result.bestMove!);
    expect(engine.getOutcome()).toEqual({ status: "CHECKMATE", winner: "w" });
  });

  test("captures hanging undefended Queen over quiet pawn pushes", () => {
    const engine = new ChessEngine(
      "rnb1kbnr/pppp1ppp/8/4p3/3qP3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1"
    );
    const result = findBestMove(engine, 3);
    expect(result.bestMove).not.toBeNull();
    // White knight on f3 captures Black's hanging queen on d4
    expect(squareToAlgebraic(result.bestMove!.from)).toBe("f3");
    expect(squareToAlgebraic(result.bestMove!.to)).toBe("d4");
  });
});
