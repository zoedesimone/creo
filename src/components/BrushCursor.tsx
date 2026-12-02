import { useState, useCallback, useEffect, useRef } from "react";

interface BrushCursorProps {
  /** The canvas element to track mouse over */
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Brush size in canvas coordinates (e.g. 1024x1024 space) */
  brushSize: number;
  /** Internal canvas width for scaling */
  canvasWidth: number;
  /** Whether cursor should be visible (hide for move/lasso tools) */
  visible: boolean;
  /** Optional color for the cursor ring */
  color?: string;
}

export function BrushCursor({ canvasRef, brushSize, canvasWidth, visible, color }: BrushCursorProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isHovering, setIsHovering] = useState(false);
  const rafRef = useRef<number>(0);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    // Cancel previous rAF to avoid stacking
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      setPosition({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    });
  }, [canvasRef]);

  const handleMouseEnter = useCallback(() => setIsHovering(true), []);
  const handleMouseLeave = useCallback(() => {
    setIsHovering(false);
    setPosition(null);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;

    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseenter", handleMouseEnter);
    canvas.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      canvas.removeEventListener("mousemove", handleMouseMove);
      canvas.removeEventListener("mouseenter", handleMouseEnter);
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [canvasRef, visible, handleMouseMove, handleMouseEnter, handleMouseLeave]);

  if (!visible || !isHovering || !position) return null;

  // Scale brush size from canvas space to display space
  const canvas = canvasRef.current;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const scale = rect.width / canvasWidth;
  const displaySize = brushSize * scale;

  const ringColor = color || "rgba(255, 255, 255, 0.85)";

  return (
    <div
      className="pointer-events-none absolute z-50"
      style={{
        left: position.x - displaySize / 2,
        top: position.y - displaySize / 2,
        width: displaySize,
        height: displaySize,
        borderRadius: "50%",
        border: `1.5px solid ${ringColor}`,
        boxShadow: `0 0 0 1px rgba(0, 0, 0, 0.4)`,
        willChange: "transform",
      }}
    />
  );
}
