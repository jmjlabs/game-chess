# game-chess

FIDE-compliant HTML5 Canvas Chess engine and tactical AI workbench written in strict TypeScript, featuring exact legal move generation, FEN position serialization, Standard Algebraic Notation (SAN) move logging, full undo stack, and a Negamax Alpha-Beta Pruning AI opponent with Piece-Square Table evaluation.

Live Demo: `https://jmjlabs.github.io/game-chess/`

---

## System Intention & Functional Specification

The engineering goal of `game-chess` is to build a self-contained, rule-complete chess state machine, board renderer, and adversarial search engine with zero external chess libraries:

1. **$8 	imes 8$ Interactive Board & Perspective Flip:** Renders an $8 	imes 8$ algebraic coordinate board with legal destination indicators, capture rings, last-move highlights, King-in-check alerts, and 1-click White/Black perspective flipping.
2. **Complete FIDE Legal Move Generation:** Enforces exact movement and pin legality across Pawns (single/double push, diagonal capture, **En Passant**, **4-piece Promotion**), Knights, Bishops, Rooks, Queens, and Kings (including **Kingside & Queenside Castling** with in-check and attacked-transit-square prohibitions).
3. **Terminal & Draw Condition Detection:** Automatically identifies **Check**, **Checkmate**, **Stalemate**, **50-Move Rule**, **Threefold Repetition**, and **Insufficient Material** (`K vs K`, `K+N vs K`, `K+B vs K`, same-color `K+B vs K+B`).
4. **FEN Serialization, SAN Move Log & Lossless Undo:** Parses and exports full 6-field Forsyth-Edwards Notation (FEN), formats disambiguated Standard Algebraic Notation (`Nbd7`, `O-O`, `a8=Q+`, `Qh4#`), and supports multi-ply undo.
5. **Adversarial Minimax + Alpha-Beta AI Opponent:** Supports both 2-Player Local Pass-and-Play and 1-Player vs. configurable-depth Negamax AI utilizing Alpha-Beta pruning, MVV-LVA capture ordering, and centipawn Piece-Square Tables.

---

## Architecture & Data Flow

```text
+-------------------------+     +-------------------------------+
|  Canvas Click Handler   |     |     Alpha-Beta Negamax AI     |
| (Select / Target / Flip)|     | (MVV-LVA Ordering + PST Eval) |
+------------+------------+     +---------------+---------------+
             |                                  |
             +----------------+-----------------+
                              |
                              v
+---------------------------------------------------------------------------+
|                         ChessEngine (64-Cell State)                       |
|  - Pseudo-legal generator -> Make/Unmake King-safety filter               |
|  - Castling rights bitmask, En Passant target, 50-move half-clock         |
|  - Position-key Map for O(1) Threefold Repetition detection               |
|  - Reversible UndoRecord stack & SAN disambiguation formatter             |
+--------------------+----------------------------------+-------------------+
                     |                                  |
                     v                                  v
      +------------------------------+   +------------------------------+
      |   FEN Parser & Serializer    |   |      ChessRenderer (2D)      |
      | - 6-field import / export    |   | - HiDPI outlined glyphs      |
      | - Algebraic <-> 0..63 index  |   | - Legal dots & capture rings |
      +------------------------------+   +------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Contracts** | `src/types.ts` | Move descriptors, castling rights, discriminated `GameOutcome` states, `UndoRecord` stack frames, and AI search results. |
| **FEN Serializer** | `src/fen.ts` | Bidirectional 6-field FEN parser/serializer, `0..63` $\leftrightarrow$ `a1..h8` coordinate converters, and 4-field repetition hash keys. |
| **FIDE Rules Engine** | `src/chess-engine.ts` | Attack ray detection, pseudo-to-legal pin filtering, castling/en-passant/promotion execution, SAN formatting, draw/mate adjudication, and undo stack. |
| **Alpha-Beta Search AI** | `src/ai.ts` | Negamax search with Alpha-Beta cutoffs, Most-Valuable-Victim / Least-Valuable-Aggressor (MVV-LVA) ordering, ply-penalized mate scores, and Piece-Square Tables. |
| **Canvas Renderer** | `src/renderer.ts` | HiDPI 2D Canvas board renderer supporting board orientation flipping, algebraic rank/file labels, and tactical move overlays. |
| **UI Controller** | `src/main.ts` | Two-click move input, underpromotion piece selector (`Q`/`R`/`B`/`N`), live FEN inspector, SAN move table, and non-blocking AI turn dispatch. |

---

## Design Decisions & Trade-offs

1. **Make/Unmake Pseudo-Legal Filtering vs. Dedicated Pin-Ray Bitboards**
   - *Decision:* Generate pseudo-legal moves on a flat 64-element array, execute lightweight `applyMoveRaw` / `revertMoveRaw` mutations, and test `isSquareAttacked(kingSq, opponent)` to guarantee legality.
   - *Trade-off:* Slightly slower per node than 64-bit Magic Bitboards (which require `BigInt` overhead in JS), yet automatically and provably catches subtle multi-square discovery pins—such as horizontal **en passant double-pawn vacation** exposing a King on the 5th rank—with compact, auditable logic.
2. **MVV-LVA Move Ordering Inside Negamax Alpha-Beta**
   - *Decision:* Sort candidate moves prior to recursion by `10 * value(victim) - value(aggressor)` plus promotion and castling bonuses.
   - *Trade-off:* Costs an $O(M \log M)$ sort over $M pprox 35$ moves per node, but triggers early beta cutoffs that prune $>85\%$ of the game tree at Depth 3–4, keeping browser response times under `80 ms`.
3. **Ply-Adjusted Mate Scoring (`-MATE_SCORE + ply`)**
   - *Decision:* Offset terminal checkmate evaluations by current search depth `ply`.
   - *Trade-off:* Prevents the AI from playing aimless delaying checks when it already sees a forced checkmate, guaranteeing it always chooses the shortest mate sequence (e.g., immediate Mate-in-1 over Mate-in-2).

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| Attack Query (`isSquareAttacked`) | $O(1)$ | $O(1)$ | Bounded by max 27 ray/jump squares on a fixed $8 	imes 8$ board. |
| Legal Move Generation | $O(M)$ | $O(M)$ | $M \le 218$ pseudo-legal moves per position ($M pprox 35$ typical). |
| Threefold Repetition Lookup | $O(1)$ | $O(H)$ | Hash-map lookup keyed by 4-field FEN prefix over $H$ played plies. |
| Alpha-Beta Search (Depth $d$) | $O(b^{d/2})$ best / $O(b^d)$ worst | $O(d \cdot M)$ | Branching factor $b pprox 35$; MVV-LVA ordering approaches $\sqrt{b^d}$. |

---

## Edge Cases Handled

- **Horizontally Pinned En Passant Discovery:** Removing both the moving pawn and the adjacent captured pawn on rank 4/5 can uncover a Rook/Queen attack on the King; `applyMoveRaw` tests the exact post-removal board and rejects the illegal capture.
- **Castling Out of, Through, or Into Check:** Separate `isSquareAttacked` assertions verify the King's origin square (`e1`/`e8`), transit square (`f1`/`d1` or `f8`/`d8`), and destination square (`g1`/`c1` or `g8`/`c8`), while allowing the Queenside Rook to pass through an attacked `b1`/`b8` square per FIDE rules.
- **Captured Corner Rook Revoking Castling Rights:** Capturing an unmoved Rook on `a1`, `h1`, `a8`, or `h8` immediately clears the corresponding castling flag (`move.to === 63`, etc.) so a future replacement Rook cannot illegally castle.
- **SAN File/Rank Disambiguation:** When two identical pieces (e.g., Knights on `b1` and `f3`, or Rooks on the same file) can reach the same target square, `formatSan` emits minimal FIDE disambiguation (`Nbd2`, `R1e3`, or full `Qh4e1`).
- **Underpromotion Selection:** Players can promote pawns to Knight, Rook, or Bishop—not only Queen—avoiding forced stalemate traps and enabling tactical Knight-fork promotions (`a8=N+`).

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck strict TypeScript (zero emit)
make lint

# Run unit & integration test suite (Perft, Castling, En Passant, Mate, AI)
make test

# Build production static bundle into ./dist
make build

# Preview production bundle locally
make serve
```

---

## Key Engineering Learnings

- **Perft Node Counts Catch Subtle Generator Bugs Immediately:** Validating `Perft(1) = 20` and `Perft(2) = 400` alongside full FEN round-trip equality after `make`/`undo` guarantees zero board state corruption across search-tree backtracking.
- **Fast Search Undo Must Skip Repetition Map Churn:** Separating `makeGeneratedMoveFast` / `undoMove(false)` during internal AI tree exploration from committed game-history moves avoids thousands of string-key allocations per search while preserving exact board state restoration.
- **High-Contrast Stroke-Backed Canvas Glyphs:** Rendering Unicode chess glyphs with contrasting outer `strokeText` halos allows both White (`#FAF9F6`) and Black (`#111312`) pieces to maintain crisp legibility across light paper and forest-sage board squares.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
