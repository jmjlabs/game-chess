import { findBestMove } from "./ai";
import { ChessEngine } from "./chess-engine";
import { ChessRenderer } from "./renderer";
import type { Move, PromotionPiece } from "./types";

function bootstrap(): void {
  const canvas = document.getElementById("chess-canvas") as HTMLCanvasElement | null;
  const modeSelect = document.getElementById("mode-select") as HTMLSelectElement | null;
  const depthSelect = document.getElementById("depth-select") as HTMLSelectElement | null;
  const depthWrap = document.getElementById("depth-wrap");
  const flipBtn = document.getElementById("flip-btn") as HTMLButtonElement | null;
  const undoBtn = document.getElementById("undo-btn") as HTMLButtonElement | null;
  const resetBtn = document.getElementById("reset-btn") as HTMLButtonElement | null;
  const statusText = document.getElementById("status-text");
  const moveListEl = document.getElementById("move-list");
  const fenInput = document.getElementById("fen-input") as HTMLInputElement | null;
  const promoButtons = document.querySelectorAll<HTMLButtonElement>(".promo-btn");

  if (!canvas) {
    throw new Error("Missing #chess-canvas element");
  }

  const engine = new ChessEngine();
  const renderer = new ChessRenderer(canvas);

  let vsAi = true;
  let aiDepth = 3;
  let aiThinking = false;
  let selectedSquare: number | null = null;
  let legalTargets: Move[] = [];
  let selectedPromotion: PromotionPiece = "q";

  const refreshUi = (): void => {
    renderer.render(engine, selectedSquare, legalTargets);
    if (fenInput) {
      fenInput.value = engine.toFen();
    }

    const outcome = engine.getOutcome();
    if (statusText) {
      const turnLabel = engine.getTurn() === "w" ? "White" : "Black";
      switch (outcome.status) {
        case "ACTIVE":
          statusText.textContent = aiThinking
            ? "Alpha-Beta AI thinking..."
            : `${turnLabel} to move${outcome.inCheck ? " — CHECK!" : ""}`;
          break;
        case "CHECKMATE":
          statusText.textContent = `CHECKMATE — ${outcome.winner === "w" ? "White" : "Black"} wins`;
          break;
        case "STALEMATE":
          statusText.textContent = "DRAW — Stalemate";
          break;
        case "DRAW_FIFTY_MOVE":
          statusText.textContent = "DRAW — 50-Move Rule";
          break;
        case "DRAW_THREEFOLD":
          statusText.textContent = "DRAW — Threefold Repetition";
          break;
        case "DRAW_INSUFFICIENT_MATERIAL":
          statusText.textContent = "DRAW — Insufficient Material";
          break;
      }
    }

    if (moveListEl) {
      const hist = engine.getHistory();
      const pairs: string[] = [];
      for (let i = 0; i < hist.length; i += 2) {
        const wSan = hist[i]?.san ?? "";
        const bSan = hist[i + 1]?.san ?? "";
        pairs.push(`<li>${wSan}${bSan ? ` &nbsp; ${bSan}` : ""}</li>`);
      }
      moveListEl.innerHTML = pairs.join("");
      moveListEl.parentElement?.scrollTo({
        top: moveListEl.parentElement.scrollHeight,
      });
    }
  };

  const maybeTriggerAiTurn = (): void => {
    if (!vsAi || engine.getTurn() !== "b") return;
    if (engine.getOutcome().status !== "ACTIVE") return;

    aiThinking = true;
    refreshUi();

    window.setTimeout(() => {
      const result = findBestMove(engine, aiDepth);
      aiThinking = false;
      if (result.bestMove) {
        engine.makeMove(result.bestMove);
      }
      refreshUi();
    }, 35);
  };

  canvas.addEventListener("click", (e) => {
    if (aiThinking) return;
    if (vsAi && engine.getTurn() === "b") return;
    if (engine.getOutcome().status !== "ACTIVE") return;

    const sq = renderer.canvasPointToSquare(e.clientX, e.clientY, canvas);
    if (sq === null) return;

    // Check if clicked square is a legal move destination from currently selected piece
    if (selectedSquare !== null) {
      const matching = legalTargets.filter((m) => m.to === sq);
      if (matching.length > 0) {
        const chosen =
          matching.find((m) => m.promotion === selectedPromotion) ?? matching[0]!;
        engine.makeMove(chosen);
        selectedSquare = null;
        legalTargets = [];
        refreshUi();
        maybeTriggerAiTurn();
        return;
      }
    }

    const clickedPiece = engine.getPiece(sq);
    if (clickedPiece && clickedPiece.color === engine.getTurn()) {
      selectedSquare = sq;
      legalTargets = engine.generateLegalMoves(sq);
    } else {
      selectedSquare = null;
      legalTargets = [];
    }
    refreshUi();
  });

  promoButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.dataset.piece as PromotionPiece | undefined;
      if (!p) return;
      selectedPromotion = p;
      promoButtons.forEach((b) => b.classList.toggle("btn-active", b === btn));
    });
  });

  modeSelect?.addEventListener("change", () => {
    vsAi = modeSelect.value === "ai";
    if (depthWrap) {
      depthWrap.style.display = vsAi ? "flex" : "none";
    }
    maybeTriggerAiTurn();
  });

  depthSelect?.addEventListener("change", () => {
    aiDepth = Number.parseInt(depthSelect.value, 10) || 3;
  });

  flipBtn?.addEventListener("click", () => {
    renderer.toggleFlip();
    refreshUi();
  });

  undoBtn?.addEventListener("click", () => {
    if (aiThinking) return;
    engine.undoMove();
    if (vsAi && engine.getTurn() === "b") {
      engine.undoMove();
    }
    selectedSquare = null;
    legalTargets = [];
    refreshUi();
  });

  resetBtn?.addEventListener("click", () => {
    aiThinking = false;
    engine.loadFen();
    selectedSquare = null;
    legalTargets = [];
    refreshUi();
  });

  refreshUi();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
