import type { ChessEngine } from "./chess-engine";
import type { Move, Piece } from "./types";

const PALETTE = {
  lightSquare: "#F3F1EA",
  darkSquare: "#9CB4A8",
  selectedSquare: "#56C29C",
  lastMoveTint: "rgba(86, 194, 156, 0.34)",
  checkSquare: "#E06C75",
  charcoal: "#111312",
  paper: "#FAF9F6",
  emeraldDeep: "#1B634B",
};

const GLYPHS: Record<string, string> = {
  wk: "♚",
  wq: "♛",
  wr: "♜",
  wb: "♝",
  wn: "♞",
  wp: "♟",
  bk: "♚",
  bq: "♛",
  br: "♜",
  bb: "♝",
  bn: "♞",
  bp: "♟",
};

export class ChessRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly boardPx = 560;
  private readonly sqPx = 70;
  private flipped = false;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to acquire 2D canvas context");
    }
    this.ctx = ctx;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = this.boardPx * dpr;
    canvas.height = this.boardPx * dpr;
    this.ctx.scale(dpr, dpr);
  }

  public toggleFlip(): boolean {
    this.flipped = !this.flipped;
    return this.flipped;
  }

  public isFlipped(): boolean {
    return this.flipped;
  }

  public canvasPointToSquare(
    clientX: number,
    clientY: number,
    canvas: HTMLCanvasElement
  ): number | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    if (normX < 0 || normX >= 1 || normY < 0 || normY >= 1) return null;

    let col = Math.floor(normX * 8);
    let row = Math.floor(normY * 8);
    if (this.flipped) {
      col = 7 - col;
      row = 7 - row;
    }
    return row * 8 + col;
  }

  public render(
    engine: ChessEngine,
    selectedSquare: number | null,
    legalTargets: ReadonlyArray<Move>
  ): void {
    const { ctx } = this;
    const history = engine.getHistory();
    const lastMove = history.length > 0 ? history[history.length - 1]!.move : null;
    const inCheckKingSq = engine.isInCheck()
      ? engine.findKingSquare(engine.getTurn())
      : -1;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = r * 8 + c;
        const drawCol = this.flipped ? 7 - c : c;
        const drawRow = this.flipped ? 7 - r : r;
        const x = drawCol * this.sqPx;
        const y = drawRow * this.sqPx;

        const isLight = (r + c) % 2 === 0;
        ctx.fillStyle = isLight ? PALETTE.lightSquare : PALETTE.darkSquare;
        ctx.fillRect(x, y, this.sqPx, this.sqPx);

        if (lastMove && (sq === lastMove.from || sq === lastMove.to)) {
          ctx.fillStyle = PALETTE.lastMoveTint;
          ctx.fillRect(x, y, this.sqPx, this.sqPx);
        }

        if (sq === inCheckKingSq) {
          ctx.fillStyle = PALETTE.checkSquare;
          ctx.fillRect(x, y, this.sqPx, this.sqPx);
        }

        if (sq === selectedSquare) {
          ctx.fillStyle = PALETTE.selectedSquare;
          ctx.fillRect(x, y, this.sqPx, this.sqPx);
        }

        // Coordinate rank/file annotations on outer board perimeter
        if (drawCol === 0) {
          ctx.fillStyle = isLight ? PALETTE.emeraldDeep : PALETTE.charcoal;
          ctx.font = '700 11px ui-monospace, "SFMono-Regular", Menlo, monospace';
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(String(8 - r), x + 4, y + 4);
        }
        if (drawRow === 7) {
          ctx.fillStyle = isLight ? PALETTE.emeraldDeep : PALETTE.charcoal;
          ctx.font = '700 11px ui-monospace, "SFMono-Regular", Menlo, monospace';
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          ctx.fillText(String.fromCharCode(97 + c), x + this.sqPx - 4, y + this.sqPx - 3);
        }

        const piece = engine.getPiece(sq);
        if (piece) {
          this.drawPiece(piece, x + this.sqPx / 2, y + this.sqPx / 2 + 2);
        }
      }
    }

    // Legal destination markers
    const seenDestinations = new Set<number>();
    for (const m of legalTargets) {
      if (seenDestinations.has(m.to)) continue;
      seenDestinations.add(m.to);

      const r = Math.floor(m.to / 8);
      const c = m.to % 8;
      const drawCol = this.flipped ? 7 - c : c;
      const drawRow = this.flipped ? 7 - r : r;
      const cx = (drawCol + 0.5) * this.sqPx;
      const cy = (drawRow + 0.5) * this.sqPx;

      if (m.captured) {
        ctx.strokeStyle = PALETTE.emeraldDeep;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, this.sqPx * 0.41, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = PALETTE.emeraldDeep;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawPiece(piece: Piece, cx: number, cy: number): void {
    const { ctx } = this;
    const glyph = GLYPHS[`${piece.color}${piece.type}`] ?? "?";
    ctx.font = '46px "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (piece.color === "w") {
      ctx.lineWidth = 3;
      ctx.strokeStyle = PALETTE.charcoal;
      ctx.strokeText(glyph, cx, cy);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillText(glyph, cx, cy);
    } else {
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = PALETTE.paper;
      ctx.strokeText(glyph, cx, cy);
      ctx.fillStyle = PALETTE.charcoal;
      ctx.fillText(glyph, cx, cy);
    }
  }
}
