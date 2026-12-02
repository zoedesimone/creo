import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from "react";
import { Button } from "@/components/ui/button";
import { Check, X, Copy } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { BrushCursor } from "@/components/BrushCursor";
import { toast } from "sonner";

interface Stroke {
  tool: "brush" | "eraser" | "lasso";
  points: { x: number; y: number }[];
  size: number;
}

interface SelectedRegion {
  boundaryPath: { x: number; y: number }[];
  imageData: ImageData;
  boundingBox: { x: number; y: number; width: number; height: number };
  position: { x: number; y: number };
  scale: number;
  rotation: number;
}

interface HistoryState {
  type: 'strokes' | 'selection';
  strokes: Stroke[];
  canvasSnapshot?: string;
  selectedRegion: SelectedRegion | null;
}

export interface MaskEditorHandle {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  flushAutoSave: () => string | null;
}

interface MaskEditorProps {
  imageUrl: string | null;
  mode: "mask" | "sketch";
  tool: "brush" | "eraser" | "lasso" | "move";
  brushSize: number;
  overlayImageUrl?: string;
  overlayOpacity?: number;
  onModeChange: (mode: "mask" | "sketch") => void;
  onToolChange: (tool: "brush" | "eraser" | "lasso" | "move") => void;
  onMaskComplete: (maskDataUrl: string) => void;
  onSketchComplete?: (sketchDataUrl: string) => void;
  onAutoSave?: (sketchDataUrl: string) => void;
  onCleanupLines?: () => void;
  isGenerating?: boolean;
  isRefining?: boolean;
  onCanUndoChange?: (canUndo: boolean) => void;
  onCanRedoChange?: (canRedo: boolean) => void;
}

export const MaskEditor = forwardRef<MaskEditorHandle, MaskEditorProps>(({ 
  imageUrl, mode, tool, brushSize, overlayImageUrl, overlayOpacity,
  onModeChange, onToolChange, 
  onMaskComplete, onSketchComplete, onAutoSave, onCleanupLines, 
  isGenerating = false, isRefining = false, onCanUndoChange, onCanRedoChange 
}, ref) => {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartPos, setDragStartPos] = useState<{ x: number; y: number } | null>(null);
  const [activeHandle, setActiveHandle] = useState<string | null>(null);
  const [transformStart, setTransformStart] = useState<{ x: number; y: number; scale: number; rotation: number; centerX: number; centerY: number; initialRotationAngle?: number } | null>(null);
  const [historyStack, setHistoryStack] = useState<HistoryState[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [redoStack, setRedoStack] = useState<HistoryState[]>([]);

  // Per-image history cache: preserves undo/redo when switching layers
  const historyCache = useRef<Map<string, { stack: HistoryState[]; index: number; redo: HistoryState[] }>>(new Map());
  const prevImageUrlRef = useRef<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const sketchCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawing = useRef(false);

  // Always-current mirrors of state, so debounced timers never read stale values
  const selectedRegionRef = useRef<SelectedRegion | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  selectedRegionRef.current = selectedRegion;
  strokesRef.current = strokes;

  const CANVAS_WIDTH = 1024;
  const CANVAS_HEIGHT = 1024;

  // Feather mask edges with a subtle blur to soften boundaries
  const featherMask = (maskCanvas: HTMLCanvasElement): string => {
    const temp = document.createElement("canvas");
    temp.width = maskCanvas.width;
    temp.height = maskCanvas.height;
    const ctx = temp.getContext("2d")!;
    ctx.filter = "blur(12px)";
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.filter = "none";

    // Sanitize: set all RGB to white, keep alpha only.
    // Prevents black-under-transparent from bleeding into the AI model.
    const imageData = ctx.getImageData(0, 0, temp.width, temp.height);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i]     = 255; // R
      d[i + 1] = 255; // G
      d[i + 2] = 255; // B
      // d[i + 3] unchanged (alpha)
    }
    ctx.putImageData(imageData, 0, 0);

    return temp.toDataURL("image/png");
  };

  // Expose undo/redo via ref
  useImperativeHandle(ref, () => ({
    undo: handleUndo,
    redo: handleRedo,
    canUndo: historyIndex >= 0,
    canRedo: redoStack.length > 0,
    flushAutoSave: (): string | null => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (mode !== 'sketch') return null;
      // Never bake an active lasso selection (outline + transform handles)
      // into the layer — it commits only via apply/cancel.
      if (selectedRegionRef.current) return null;
      if (strokes.length > 0) {
        commitStrokesToSketchCanvas();
      }
      const sketchCanvas = sketchCanvasRef.current;
      if (sketchCanvas) {
        const dataUrl = sketchCanvas.toDataURL("image/png");
        onAutoSave?.(dataUrl);
        return dataUrl;
      }
      return null;
    },
  }), [historyIndex, historyStack, redoStack, strokes, selectedRegion, onAutoSave, mode]);

  // Clear active lasso selection when leaving transform mode.
  // This includes switching from move -> lasso/brush/eraser/mask tool.
  useEffect(() => {
    if (tool !== "move" && selectedRegion) {
      setSelectedRegion(null);
      setActiveHandle(null);
      setTransformStart(null);
      setDragStartPos(null);
      setIsDragging(false);
      redrawFromStrokes();
    }
  }, [tool, selectedRegion]);

  // Notify parent about canUndo/canRedo changes
  useEffect(() => {
    onCanUndoChange?.(historyIndex >= 0);
  }, [historyIndex, onCanUndoChange]);

  useEffect(() => {
    onCanRedoChange?.(redoStack.length > 0);
  }, [redoStack.length, onCanRedoChange]);

  useEffect(() => {
    if (!imageUrl) return;

    // Save current history to cache for the previous image
    if (prevImageUrlRef.current && prevImageUrlRef.current !== imageUrl) {
      historyCache.current.set(prevImageUrlRef.current, {
        stack: historyStack,
        index: historyIndex,
        redo: redoStack,
      });
    }
    prevImageUrlRef.current = imageUrl;

    // Restore cached history for the new image, or start fresh
    const cached = historyCache.current.get(imageUrl);
    if (cached) {
      setStrokes([]);
      setHistoryStack(cached.stack);
      setHistoryIndex(cached.index);
      setRedoStack(cached.redo);
    } else {
      setStrokes([]);
      setHistoryStack([]);
      setHistoryIndex(-1);
      setRedoStack([]);
    }

    const displayCanvas = displayCanvasRef.current;
    const maskCanvas = maskCanvasRef.current;
    const sketchCanvas = sketchCanvasRef.current;
    const img = imgRef.current;
    
    if (!displayCanvas || !maskCanvas || !sketchCanvas || !img) return;
    
    displayCanvas.width = CANVAS_WIDTH;
    displayCanvas.height = CANVAS_HEIGHT;
    maskCanvas.width = CANVAS_WIDTH;
    maskCanvas.height = CANVAS_HEIGHT;
    sketchCanvas.width = CANVAS_WIDTH;
    sketchCanvas.height = CANVAS_HEIGHT;

    const mctx = maskCanvas.getContext("2d");
    if (!mctx) return;
    
    mctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    mctx.fillStyle = "#ffffff";
    mctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    img.crossOrigin = "anonymous";
    img.onload = () => {
      const sctx = sketchCanvas.getContext("2d");
      const dctx = displayCanvas.getContext("2d");
      if (sctx) {
        sctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        sctx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        
        if (dctx) {
          dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
          dctx.drawImage(sketchCanvas, 0, 0);
        }
      }
    };
    img.src = imageUrl;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl]);

  useEffect(() => {
    if (!imageUrl) return;
    const displayCanvas = displayCanvasRef.current;
    const sketchCanvas = sketchCanvasRef.current;
    const maskCanvas = maskCanvasRef.current;
    if (!displayCanvas || !sketchCanvas) return;

    const dctx = displayCanvas.getContext("2d");
    if (!dctx) return;

    // Clear mask strokes when switching away from mask mode
    if (mode === "sketch") {
      setStrokes([]);
      // Reset mask canvas to fully white (no mask)
      if (maskCanvas) {
        const mctx = maskCanvas.getContext("2d");
        if (mctx) {
          mctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
          mctx.fillStyle = "#ffffff";
          mctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        }
      }
      dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      dctx.drawImage(sketchCanvas, 0, 0);
    } else {
      // Entering mask mode: clear display for mask overlay, but preserve sketch canvas
      setStrokes([]);
      dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const getRelativePos = (evt: React.MouseEvent<HTMLCanvasElement, MouseEvent>) => {
    const canvas = evt.target as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_WIDTH / rect.width;
    const scaleY = CANVAS_HEIGHT / rect.height;
    return { 
      x: (evt.clientX - rect.left) * scaleX, 
      y: (evt.clientY - rect.top) * scaleY 
    };
  };

  const getHandleAtPosition = (pos: { x: number; y: number }, region: SelectedRegion): string | null => {
    const { position, boundingBox, scale } = region;
    const scaledWidth = boundingBox.width * scale;
    const scaledHeight = boundingBox.height * scale;
    const handleSize = 12;
    const rotationHandleOffset = 30;

    const corners = [
      { name: 'top-left', x: position.x, y: position.y },
      { name: 'top-right', x: position.x + scaledWidth, y: position.y },
      { name: 'bottom-left', x: position.x, y: position.y + scaledHeight },
      { name: 'bottom-right', x: position.x + scaledWidth, y: position.y + scaledHeight },
    ];

    const edges = [
      { name: 'top', x: position.x + scaledWidth / 2, y: position.y },
      { name: 'right', x: position.x + scaledWidth, y: position.y + scaledHeight / 2 },
      { name: 'bottom', x: position.x + scaledWidth / 2, y: position.y + scaledHeight },
      { name: 'left', x: position.x, y: position.y + scaledHeight / 2 },
    ];

    const rotateHandle = { x: position.x + scaledWidth / 2, y: position.y - rotationHandleOffset };
    if (Math.hypot(pos.x - rotateHandle.x, pos.y - rotateHandle.y) < handleSize) {
      return 'rotate';
    }

    for (const corner of corners) {
      if (Math.abs(pos.x - corner.x) < handleSize && Math.abs(pos.y - corner.y) < handleSize) {
        return corner.name;
      }
    }

    for (const edge of edges) {
      if (Math.abs(pos.x - edge.x) < handleSize && Math.abs(pos.y - edge.y) < handleSize) {
        return edge.name;
      }
    }

    if (
      pos.x >= position.x &&
      pos.x <= position.x + scaledWidth &&
      pos.y >= position.y &&
      pos.y <= position.y + scaledHeight
    ) {
      return 'move';
    }

    return null;
  };

  const calculateRotation = (centerX: number, centerY: number, mouseX: number, mouseY: number): number => {
    return Math.atan2(mouseY - centerY, mouseX - centerX) * 180 / Math.PI;
  };

  const calculateScale = (handle: string, startPos: { x: number; y: number }, currentPos: { x: number; y: number }, center: { x: number; y: number }): number => {
    const startDistance = Math.hypot(startPos.x - center.x, startPos.y - center.y);
    const currentDistance = Math.hypot(currentPos.x - center.x, currentPos.y - center.y);
    return currentDistance / startDistance;
  };

  const saveHistory = (type: 'strokes' | 'selection') => {
    const sketchCanvas = sketchCanvasRef.current;
    if (!sketchCanvas) return;

    const newState: HistoryState = {
      type,
      strokes: [...strokes],
      selectedRegion: selectedRegion ? { ...selectedRegion } : null,
      canvasSnapshot: type === 'selection' ? sketchCanvas.toDataURL() : undefined,
    };

    setHistoryStack((prev) => {
      const truncated = prev.slice(0, historyIndex + 1);
      const newStack = [...truncated, newState];
      return newStack.slice(-20);
    });
    setHistoryIndex((prev) => Math.min(prev + 1, 19));
    setRedoStack([]); // New action clears redo
  };

  const startStroke = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!imageUrl) return;
    
    if (tool === "move" && selectedRegion) {
      const pos = getRelativePos(e);
      const handle = getHandleAtPosition(pos, selectedRegion);
      
      if (handle) {
        const { position, boundingBox, scale, rotation } = selectedRegion;
        const scaledWidth = boundingBox.width * scale;
        const scaledHeight = boundingBox.height * scale;
        const centerX = position.x + scaledWidth / 2;
        const centerY = position.y + scaledHeight / 2;
        
        setActiveHandle(handle);
        
        const initialRotationAngle = handle === 'rotate' 
          ? calculateRotation(centerX, centerY, pos.x, pos.y)
          : undefined;
        
        setTransformStart({
          x: pos.x,
          y: pos.y,
          scale,
          rotation,
          centerX,
          centerY,
          initialRotationAngle,
        });
        
        if (handle === 'move') {
          setIsDragging(true);
          setDragStartPos({ x: pos.x - position.x, y: pos.y - position.y });
        }
      }
      return;
    }
    
    if (mode === "mask" || (mode === "sketch" && tool !== "lasso")) {
      saveHistory('strokes');
    }
    
    isDrawing.current = true;
    const pos = getRelativePos(e);
    const newStroke: Stroke = { tool: tool === "move" ? "brush" : tool, points: [pos], size: brushSize };
    setStrokes((prev) => {
      const next = [...prev, newStroke];
      // Paint immediately so a single click gives instant feedback
      redrawFromStrokes(next);
      return next;
    });
  };

  const moveStroke = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeHandle && selectedRegion && transformStart) {
      const pos = getRelativePos(e);
      
      if (activeHandle === 'move') {
        if (dragStartPos) {
          setSelectedRegion({
            ...selectedRegion,
            position: {
              x: pos.x - dragStartPos.x,
              y: pos.y - dragStartPos.y,
            },
          });
        }
      } else if (activeHandle === 'rotate') {
        const currentAngle = calculateRotation(transformStart.centerX, transformStart.centerY, pos.x, pos.y);
        const deltaAngle = currentAngle - (transformStart.initialRotationAngle || 0);
        const newRotation = transformStart.rotation + deltaAngle;
        setSelectedRegion({
          ...selectedRegion,
          rotation: newRotation,
        });
      } else if (activeHandle.includes('-')) {
        const scaleFactor = calculateScale(activeHandle, transformStart, pos, { x: transformStart.centerX, y: transformStart.centerY });
        const newScale = transformStart.scale * scaleFactor;
        
        if (newScale > 0.1 && newScale < 5) {
          const { boundingBox } = selectedRegion;
          const newScaledWidth = boundingBox.width * newScale;
          const newScaledHeight = boundingBox.height * newScale;
          
          let newX = transformStart.centerX - newScaledWidth / 2;
          let newY = transformStart.centerY - newScaledHeight / 2;
          
          setSelectedRegion({
            ...selectedRegion,
            scale: newScale,
            position: { x: newX, y: newY },
          });
        }
      } else {
        const { boundingBox, position } = selectedRegion;
        const currentScale = selectedRegion.scale;
        
        if (activeHandle === 'right' || activeHandle === 'left') {
          const deltaX = activeHandle === 'right' ? (pos.x - transformStart.x) : (transformStart.x - pos.x);
          const newWidth = (boundingBox.width * currentScale) + deltaX;
          const newScale = newWidth / boundingBox.width;
          
          if (newScale > 0.1 && newScale < 5) {
            setSelectedRegion({
              ...selectedRegion,
              scale: newScale,
              position: activeHandle === 'left' ? { x: position.x - deltaX, y: position.y } : position,
            });
          }
        } else {
          const deltaY = activeHandle === 'bottom' ? (pos.y - transformStart.y) : (transformStart.y - pos.y);
          const newHeight = (boundingBox.height * currentScale) + deltaY;
          const newScale = newHeight / boundingBox.height;
          
          if (newScale > 0.1 && newScale < 5) {
            setSelectedRegion({
              ...selectedRegion,
              scale: newScale,
              position: activeHandle === 'top' ? { x: position.x, y: position.y - deltaY } : position,
            });
          }
        }
      }
      
      redrawWithSelection();
      return;
    }
    
    if (!isDrawing.current) return;
    const pos = getRelativePos(e);
    setStrokes((prev) => {
      const copy = [...prev];
      const last = copy[copy.length - 1];
      if (!last) return copy;
      last.points.push(pos);
      redrawFromStrokes(copy);
      return copy;
    });
  };

  // Commit current strokes into the sketchCanvas so they become permanent
  const commitStrokesToSketchCanvas = useCallback(() => {
    const sketchCanvas = sketchCanvasRef.current;
    const displayCanvas = displayCanvasRef.current;
    if (!sketchCanvas || !displayCanvas || mode !== 'sketch') return;
    
    const sctx = sketchCanvas.getContext("2d");
    const dctx = displayCanvas.getContext("2d");
    if (!sctx || !dctx) return;
    
    // Redraw display canvas WITHOUT selection handles before baking
    dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    dctx.drawImage(sketchCanvas, 0, 0);
    
    // Replay strokes (brush/eraser only, no lasso UI)
    for (const s of strokes) {
      if (s.tool === "lasso") continue;
      dctx.globalCompositeOperation = "source-over";
      dctx.strokeStyle = s.tool === "brush" ? "rgba(40,40,40,0.85)" : "rgb(255,255,255)";
      dctx.lineWidth = Math.max(1, Math.round(s.size * 0.6));
      dctx.lineJoin = "round";
      dctx.lineCap = "round";
      dctx.beginPath();
      for (let i = 0; i < s.points.length; i++) {
        const p = s.points[i];
        if (i === 0) { dctx.moveTo(p.x, p.y); if (s.points.length === 1) dctx.lineTo(p.x + 0.01, p.y); }
        else dctx.lineTo(p.x, p.y);
      }
      dctx.stroke();
    }
    
    // Now bake the clean display into sketch canvas
    sctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    sctx.drawImage(displayCanvas, 0, 0);
    
    // Clear strokes since they're now part of the base
    setStrokes([]);
    setHistoryStack([]);
    setHistoryIndex(-1);
    setRedoStack([]);
  }, [mode, strokes]);

  // Auto-commit strokes when tool changes (e.g. switching from eraser to brush)
  // Skip if there's an active lasso selection — those get committed via apply/cancel, not auto-save.
  const prevToolRef = useRef(tool);
  useEffect(() => {
    if (prevToolRef.current !== tool && mode === 'sketch' && strokes.length > 0 && !selectedRegion) {
      // Commit pending strokes before tool switch
      commitStrokesToSketchCanvas();
      
      // Also trigger auto-save using the clean sketch canvas (handles already committed)
      if (sketchCanvasRef.current && onAutoSave) {
        const dataUrl = sketchCanvasRef.current.toDataURL("image/png");
        onAutoSave(dataUrl);
      }
    }
    prevToolRef.current = tool;
  }, [tool, mode, strokes.length, commitStrokesToSketchCanvas, onAutoSave, selectedRegion]);

  // Debounced auto-save: exports sketch state 8s after last stroke
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Build a clean export: base sketch canvas + brush/eraser strokes only.
  // Never reads the display canvas, which can contain lasso marching-ants
  // outlines and selection transform handles.
  const exportCleanSketch = useCallback((): string | null => {
    const base = sketchCanvasRef.current;
    if (!base) return null;
    const out = document.createElement("canvas");
    out.width = CANVAS_WIDTH;
    out.height = CANVAS_HEIGHT;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(base, 0, 0);
    for (const s of strokesRef.current) {
      if (s.tool === "lasso") continue;
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = s.tool === "brush" ? "rgba(40,40,40,0.85)" : "rgb(255,255,255)";
      ctx.lineWidth = Math.max(1, Math.round(s.size * 0.6));
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i < s.points.length; i++) {
        const p = s.points[i];
        if (i === 0) { ctx.moveTo(p.x, p.y); if (s.points.length === 1) ctx.lineTo(p.x + 0.01, p.y); }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    return out.toDataURL("image/png");
  }, []);

  const scheduleAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      // Skip auto-save while a lasso selection is active or a lasso is in
      // progress — those commit via apply/cancel, not auto-save.
      if (selectedRegionRef.current || isDrawing.current) return;

      const dataUrl = exportCleanSketch();
      if (dataUrl && onAutoSave) onAutoSave(dataUrl);
    }, 8000);
  }, [onAutoSave, exportCleanSketch]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  const endStroke = () => {
    if (isDrawing.current && tool === "lasso" && mode === "sketch") {
      const lastStroke = strokes[strokes.length - 1];
      if (lastStroke && lastStroke.points.length > 2) {
        extractSelection(lastStroke.points);
      }
    }
    
    const wasDrawing = isDrawing.current;
    isDrawing.current = false;
    setIsDragging(false);
    setDragStartPos(null);
    setActiveHandle(null);
    setTransformStart(null);

    // Auto-export mask after each stroke so maskDataUrl stays current
    if (wasDrawing && mode === "mask" && maskCanvasRef.current) {
      const dataUrl = featherMask(maskCanvasRef.current);
      onMaskComplete(dataUrl);
    }

    // Schedule auto-save after sketch drawing, but never for lasso/move —
    // those are selection interactions committed via apply/cancel.
    if (wasDrawing && mode === "sketch" && tool !== "lasso" && tool !== "move") {
      scheduleAutoSave();
    }
  };

  const extractSelection = (points: { x: number; y: number }[]) => {
    const sketchCanvas = sketchCanvasRef.current;
    if (!sketchCanvas) return;

    // Cancel any pending auto-save so the in-progress selection can't be baked in
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    
    const ctx = sketchCanvas.getContext("2d");
    if (!ctx) return;

    // Save a snapshot of the canvas BEFORE cutting, so cancel can restore it
    const preExtractSnapshot: HistoryState = {
      type: 'selection',
      strokes: [...strokes],
      selectedRegion: null,
      canvasSnapshot: sketchCanvas.toDataURL(),
    };
    setHistoryStack((prev) => {
      const truncated = prev.slice(0, historyIndex + 1);
      const newStack = [...truncated, preExtractSnapshot];
      return newStack.slice(-20);
    });
    setHistoryIndex((prev) => Math.min(prev + 1, 19));

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.floor(Math.min(...xs));
    const minY = Math.floor(Math.min(...ys));
    const maxX = Math.ceil(Math.max(...xs));
    const maxY = Math.ceil(Math.max(...ys));
    const width = maxX - minX;
    const height = maxY - minY;

    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = width;
    tempCanvas.height = height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) return;

    tempCtx.save();
    tempCtx.beginPath();
    points.forEach((p, i) => {
      if (i === 0) tempCtx.moveTo(p.x - minX, p.y - minY);
      else tempCtx.lineTo(p.x - minX, p.y - minY);
    });
    tempCtx.closePath();
    tempCtx.clip();

    tempCtx.drawImage(sketchCanvas, -minX, -minY);
    tempCtx.restore();

    const imageData = tempCtx.getImageData(0, 0, width, height);

    ctx.save();
    ctx.beginPath();
    points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = "white";
    ctx.fill();
    ctx.restore();

    setSelectedRegion({
      boundaryPath: points,
      imageData,
      boundingBox: { x: minX, y: minY, width, height },
      position: { x: minX, y: minY },
      scale: 1.0,
      rotation: 0,
    });

    onToolChange("move");
    setStrokes([]);
    redrawWithSelection();
    toast.success("Selection created! Drag to move it.");
  };

  const redrawWithSelection = () => {
    if (!selectedRegion) {
      redrawFromStrokes();
      return;
    }

    const displayCanvas = displayCanvasRef.current;
    const sketchCanvas = sketchCanvasRef.current;
    if (!displayCanvas || !sketchCanvas) return;

    const dctx = displayCanvas.getContext("2d");
    if (!dctx) return;

    dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    dctx.drawImage(sketchCanvas, 0, 0);

    const { imageData, boundingBox, position, scale, rotation } = selectedRegion;
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = boundingBox.width;
    tempCanvas.height = boundingBox.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (tempCtx) {
      tempCtx.putImageData(imageData, 0, 0);
      
      const scaledWidth = boundingBox.width * scale;
      const scaledHeight = boundingBox.height * scale;
      const centerX = position.x + scaledWidth / 2;
      const centerY = position.y + scaledHeight / 2;
      
      dctx.save();
      dctx.translate(centerX, centerY);
      dctx.rotate(rotation * Math.PI / 180);
      dctx.scale(scale, scale);
      dctx.translate(-boundingBox.width / 2, -boundingBox.height / 2);
      dctx.drawImage(tempCanvas, 0, 0);
      dctx.restore();

      dctx.strokeStyle = "rgba(0, 150, 255, 0.8)";
      dctx.lineWidth = 2;
      dctx.setLineDash([5, 5]);
      dctx.strokeRect(position.x, position.y, scaledWidth, scaledHeight);
      dctx.setLineDash([]);
      
      const handleSize = 8;
      const rotationHandleOffset = 30;
      
      const corners = [
        { x: position.x, y: position.y },
        { x: position.x + scaledWidth, y: position.y },
        { x: position.x, y: position.y + scaledHeight },
        { x: position.x + scaledWidth, y: position.y + scaledHeight },
      ];
      
      dctx.fillStyle = "white";
      dctx.strokeStyle = "rgba(0, 150, 255, 1)";
      dctx.lineWidth = 2;
      
      corners.forEach(corner => {
        dctx.fillRect(corner.x - handleSize / 2, corner.y - handleSize / 2, handleSize, handleSize);
        dctx.strokeRect(corner.x - handleSize / 2, corner.y - handleSize / 2, handleSize, handleSize);
      });
      
      const edgeHandles = [
        { x: position.x + scaledWidth / 2, y: position.y },
        { x: position.x + scaledWidth, y: position.y + scaledHeight / 2 },
        { x: position.x + scaledWidth / 2, y: position.y + scaledHeight },
        { x: position.x, y: position.y + scaledHeight / 2 },
      ];
      
      edgeHandles.forEach(edge => {
        dctx.fillRect(edge.x - handleSize / 2, edge.y - handleSize / 2, handleSize, handleSize);
        dctx.strokeRect(edge.x - handleSize / 2, edge.y - handleSize / 2, handleSize, handleSize);
      });
      
      const rotateHandle = { x: position.x + scaledWidth / 2, y: position.y - rotationHandleOffset };
      dctx.beginPath();
      dctx.arc(rotateHandle.x, rotateHandle.y, handleSize / 2, 0, Math.PI * 2);
      dctx.fill();
      dctx.stroke();
      
      dctx.beginPath();
      dctx.moveTo(rotateHandle.x, rotateHandle.y + handleSize / 2);
      dctx.lineTo(position.x + scaledWidth / 2, position.y);
      dctx.stroke();
      
      dctx.fillStyle = "rgba(0, 0, 0, 0.7)";
      dctx.fillRect(position.x, position.y - 40, 120, 30);
      dctx.fillStyle = "white";
      dctx.font = "12px sans-serif";
      dctx.fillText(`Scale: ${(scale * 100).toFixed(0)}%`, position.x + 5, position.y - 25);
      dctx.fillText(`Rotation: ${rotation.toFixed(0)}°`, position.x + 5, position.y - 10);
    }
  };

  const redrawFromStrokes = (list: Stroke[] = strokes) => {
    const dctx = displayCanvasRef.current!.getContext("2d")!;
    
    if (mode === "mask") {
      const mctx = maskCanvasRef.current!.getContext("2d")!;

      dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      mctx.globalCompositeOperation = "source-over";
      mctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      mctx.fillStyle = "rgba(255, 255, 255, 1)";
      mctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      for (const s of list) {
        if (s.tool === "brush") {
          dctx.globalCompositeOperation = "source-over";
          dctx.strokeStyle = "rgba(0,98,255,0.5)";
        } else {
          dctx.globalCompositeOperation = "destination-out";
          dctx.strokeStyle = "rgba(0,0,0,1)";
        }
        dctx.lineWidth = s.size;
        dctx.lineJoin = "round";
        dctx.lineCap = "round";
        dctx.beginPath();
        for (let i = 0; i < s.points.length; i++) {
          const p = s.points[i];
          if (i === 0) { dctx.moveTo(p.x, p.y); if (s.points.length === 1) dctx.lineTo(p.x + 0.01, p.y); }
          else dctx.lineTo(p.x, p.y);
        }
        dctx.stroke();

        if (s.tool === "brush") {
          mctx.globalCompositeOperation = "destination-out";
          mctx.strokeStyle = "rgba(255, 255, 255, 1)";
        } else {
          mctx.globalCompositeOperation = "source-over";
          mctx.strokeStyle = "rgba(0, 0, 0, 1)";
        }
        mctx.lineWidth = s.size;
        mctx.lineJoin = "round";
        mctx.lineCap = "round";
        mctx.beginPath();
        for (let i = 0; i < s.points.length; i++) {
          const p = s.points[i];
          if (i === 0) { mctx.moveTo(p.x, p.y); if (s.points.length === 1) mctx.lineTo(p.x + 0.01, p.y); }
          else mctx.lineTo(p.x, p.y);
        }
        mctx.stroke();
      }
    } else {
      const baseCanvas = sketchCanvasRef.current!;

      dctx.globalCompositeOperation = "source-over";
      dctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      dctx.drawImage(baseCanvas, 0, 0);

      for (const s of list) {
        if (s.tool === "lasso") {
          dctx.globalCompositeOperation = "source-over";
          dctx.strokeStyle = "rgba(0, 150, 255, 0.8)";
          dctx.lineWidth = 2;
          dctx.setLineDash([5, 5]);
          dctx.lineJoin = "round";
          dctx.lineCap = "round";
          dctx.beginPath();
          for (let i = 0; i < s.points.length; i++) {
            const p = s.points[i];
            if (i === 0) { dctx.moveTo(p.x, p.y); if (s.points.length === 1) dctx.lineTo(p.x + 0.01, p.y); }
            else dctx.lineTo(p.x, p.y);
          }
          dctx.closePath();
          dctx.stroke();
          dctx.setLineDash([]);
        } else {
          dctx.globalCompositeOperation = "source-over";
          dctx.strokeStyle = s.tool === "brush" ? "rgba(40,40,40,0.85)" : "rgb(255,255,255)";
          dctx.lineWidth = Math.max(1, Math.round(s.size * 0.6));
          dctx.lineJoin = "round";
          dctx.lineCap = "round";
          dctx.beginPath();
          for (let i = 0; i < s.points.length; i++) {
            const p = s.points[i];
            if (i === 0) { dctx.moveTo(p.x, p.y); if (s.points.length === 1) dctx.lineTo(p.x + 0.01, p.y); }
            else dctx.lineTo(p.x, p.y);
          }
          dctx.stroke();
        }
      }
    }
  };

  const restoreHistoryState = (state: HistoryState) => {
    if (state.type === 'strokes') {
      setStrokes(state.strokes);
      redrawFromStrokes(state.strokes);
    } else if (state.type === 'selection') {
      const sketchCanvas = sketchCanvasRef.current;
      if (sketchCanvas && state.canvasSnapshot) {
        const img = new Image();
        img.onload = () => {
          const ctx = sketchCanvas.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            ctx.drawImage(img, 0, 0);
            setSelectedRegion(state.selectedRegion);
            setStrokes(state.strokes);
            if (state.selectedRegion) {
              onToolChange("move");
              redrawWithSelection();
            } else {
              redrawFromStrokes(state.strokes);
            }
          }
        };
        img.src = state.canvasSnapshot;
      }
    }
  };

  const captureCurrentState = (): HistoryState => {
    const sketchCanvas = sketchCanvasRef.current;
    return {
      type: 'strokes',
      strokes: [...strokes],
      selectedRegion: selectedRegion ? { ...selectedRegion } : null,
      canvasSnapshot: mode === 'sketch' && sketchCanvas ? sketchCanvas.toDataURL() : undefined,
    };
  };

  const handleUndo = () => {
    if (historyIndex < 0) return;
    const previousState = historyStack[historyIndex];
    if (!previousState) return;

    // Save current state to redo stack before restoring
    setRedoStack(prev => [...prev, captureCurrentState()]);
    restoreHistoryState(previousState);
    setHistoryIndex((prev) => prev - 1);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const redoState = redoStack[redoStack.length - 1];

    // Save current state to history before applying redo
    const currentState = captureCurrentState();
    setHistoryStack(prev => {
      const truncated = prev.slice(0, historyIndex + 1);
      return [...truncated, currentState].slice(-20);
    });
    setHistoryIndex(prev => Math.min(prev + 1, 19));

    // Pop from redo stack and restore
    setRedoStack(prev => prev.slice(0, -1));
    restoreHistoryState(redoState);
  };

  const handleExportMask = () => {
    if (!maskCanvasRef.current) return;
    if (strokes.length === 0) {
      toast.error("Draw on the image to create a mask before continuing.");
      return;
    }
    try {
      setIsExporting(true);
      const ctx = maskCanvasRef.current.getContext("2d")!;
      const testPixel1 = ctx.getImageData(100, 100, 1, 1).data;
      const testPixel2 = ctx.getImageData(200, 200, 1, 1).data;
      const testPixel3 = ctx.getImageData(300, 300, 1, 1).data;
      console.log("Mask pixel samples (RGBA):");
      console.log("  Position (100,100):", Array.from(testPixel1), "- Alpha:", testPixel1[3]);
      console.log("  Position (200,200):", Array.from(testPixel2), "- Alpha:", testPixel2[3]);
      console.log("  Position (300,300):", Array.from(testPixel3), "- Alpha:", testPixel3[3]);
      
      const dataUrl = featherMask(maskCanvasRef.current);
      onMaskComplete(dataUrl);
    } finally {
      setIsExporting(false);
    }
  };

  const handleApplySketch = () => {
    if (!displayCanvasRef.current) return;
    if (strokes.length === 0 && !selectedRegion) {
      toast.error("Draw on the sketch to make changes before applying.");
      return;
    }
    try {
      setIsExporting(true);
      const dataUrl = displayCanvasRef.current.toDataURL("image/png");
      if (onSketchComplete) {
        onSketchComplete(dataUrl);
        setStrokes([]);
        setSelectedRegion(null);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleApplySelection = () => {
    if (!selectedRegion || !sketchCanvasRef.current) return;
    
    saveHistory('selection');
    
    const ctx = sketchCanvasRef.current.getContext("2d");
    if (!ctx) return;

    const { imageData, boundingBox, position, scale, rotation } = selectedRegion;
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = boundingBox.width;
    tempCanvas.height = boundingBox.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (tempCtx) {
      tempCtx.putImageData(imageData, 0, 0);
      
      const scaledWidth = boundingBox.width * scale;
      const scaledHeight = boundingBox.height * scale;
      const centerX = position.x + scaledWidth / 2;
      const centerY = position.y + scaledHeight / 2;
      
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(rotation * Math.PI / 180);
      ctx.scale(scale, scale);
      ctx.translate(-boundingBox.width / 2, -boundingBox.height / 2);
      ctx.drawImage(tempCanvas, 0, 0);
      ctx.restore();
    }

    setSelectedRegion(null);
    onToolChange("brush");
    redrawFromStrokes(strokes);
    toast.success("Selection applied!");
  };

  const handleCancelSelection = () => {
    if (!selectedRegion || !sketchCanvasRef.current) return;
    
    // Look for the snapshot saved before the lasso extracted the selection
    let snapshotToRestore: string | undefined;
    for (let i = historyIndex; i >= 0; i--) {
      if (historyStack[i]?.canvasSnapshot) {
        snapshotToRestore = historyStack[i].canvasSnapshot;
        break;
      }
    }

    if (snapshotToRestore) {
      const img = new Image();
      img.onload = () => {
        const ctx = sketchCanvasRef.current?.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
          ctx.drawImage(img, 0, 0);
        }
        setSelectedRegion(null);
        onToolChange("brush");
        setStrokes([]);
        redrawFromStrokes([]);
        toast.info("Selection cancelled");
      };
      img.src = snapshotToRestore;
    } else {
      // Fallback: put the extracted pixels back at original position
      const ctx = sketchCanvasRef.current.getContext("2d");
      if (!ctx) return;
      const { imageData, boundingBox } = selectedRegion;
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = boundingBox.width;
      tempCanvas.height = boundingBox.height;
      const tempCtx = tempCanvas.getContext("2d");
      if (tempCtx) {
        tempCtx.putImageData(imageData, 0, 0);
        ctx.drawImage(tempCanvas, boundingBox.x, boundingBox.y);
      }
      setSelectedRegion(null);
      onToolChange("brush");
      redrawFromStrokes(strokes);
      toast.info("Selection cancelled");
    }
  };

  const handleCopySelection = () => {
    if (!selectedRegion || !sketchCanvasRef.current) return;

    // Commit current selection at its current position
    const ctx = sketchCanvasRef.current.getContext("2d");
    if (!ctx) return;

    saveHistory('selection');

    const { imageData, boundingBox, position, scale, rotation } = selectedRegion;
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = boundingBox.width;
    tempCanvas.height = boundingBox.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) return;

    tempCtx.putImageData(imageData, 0, 0);

    const scaledWidth = boundingBox.width * scale;
    const scaledHeight = boundingBox.height * scale;
    const centerX = position.x + scaledWidth / 2;
    const centerY = position.y + scaledHeight / 2;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.scale(scale, scale);
    ctx.translate(-boundingBox.width / 2, -boundingBox.height / 2);
    ctx.drawImage(tempCanvas, 0, 0);
    ctx.restore();

    // Create a duplicate selection offset by 20px
    setSelectedRegion({
      ...selectedRegion,
      position: { x: position.x + 20, y: position.y + 20 },
    });

    toast.success("Selection duplicated!");
  };

  // Unified save: applies selection if active, then saves sketch/mask
  const handleSave = () => {
    if (mode === "sketch" && selectedRegion) {
      // Apply the transform first
      if (sketchCanvasRef.current) {
        const ctx = sketchCanvasRef.current.getContext("2d");
        if (ctx) {
          saveHistory('selection');
          const { imageData, boundingBox, position, scale, rotation } = selectedRegion;
          const tempCanvas = document.createElement("canvas");
          tempCanvas.width = boundingBox.width;
          tempCanvas.height = boundingBox.height;
          const tempCtx = tempCanvas.getContext("2d");
          if (tempCtx) {
            tempCtx.putImageData(imageData, 0, 0);
            const scaledWidth = boundingBox.width * scale;
            const scaledHeight = boundingBox.height * scale;
            const centerX = position.x + scaledWidth / 2;
            const centerY = position.y + scaledHeight / 2;
            ctx.save();
            ctx.translate(centerX, centerY);
            ctx.rotate(rotation * Math.PI / 180);
            ctx.scale(scale, scale);
            ctx.translate(-boundingBox.width / 2, -boundingBox.height / 2);
            ctx.drawImage(tempCanvas, 0, 0);
            ctx.restore();
          }
          setSelectedRegion(null);
          onToolChange("brush");
          redrawFromStrokes([]);
        }
      }
      // Now export the sketch
      if (displayCanvasRef.current && onSketchComplete) {
        const dataUrl = displayCanvasRef.current.toDataURL("image/png");
        onSketchComplete(dataUrl);
        setStrokes([]);
        setSelectedRegion(null);
        toast.success("Changes saved!");
      }
    } else if (mode === "sketch") {
      handleApplySketch();
    } else {
      handleExportMask();
    }
  };

  const hasPendingChanges = strokes.length > 0 || !!selectedRegion;

  // Handle mode switching from parent - clear strokes when mode changes
  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      if (strokes.length > 0 || selectedRegion) {
        // Mode changed externally, clear state
      }
      setStrokes([]);
      setSelectedRegion(null);
      setHistoryStack([]);
      setHistoryIndex(-1);
      prevModeRef.current = mode;
    }
  }, [mode]);

  useEffect(() => {
    if (selectedRegion && mode === "sketch") {
      redrawWithSelection();
    }
  }, [selectedRegion]);

  if (!imageUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        <p className="text-muted-foreground text-sm">Generate an image to start editing</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 h-full">
      <div ref={containerRef} className="flex-1 overflow-hidden flex items-center justify-center relative">
        {(isGenerating || isRefining) ? (
          <LoadingSpinner />
        ) : (
          <div className="relative">
            <img ref={imgRef} alt="Current" className={`select-none pointer-events-none max-w-full h-auto ${mode === "sketch" ? "invisible" : "block"}`} style={{ maxHeight: 'calc(100vh - 200px)', maxWidth: '100%' }} />
            <canvas
              ref={displayCanvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onMouseDown={startStroke}
              onMouseMove={moveStroke}
              onMouseUp={endStroke}
              onMouseLeave={endStroke}
              className={`absolute inset-0 w-full h-full ${
                tool === "move" && selectedRegion
                  ? activeHandle === 'rotate'
                    ? 'cursor-alias'
                    : activeHandle?.includes('top-left') || activeHandle?.includes('bottom-right')
                    ? 'cursor-nwse-resize'
                    : activeHandle?.includes('top-right') || activeHandle?.includes('bottom-left')
                    ? 'cursor-nesw-resize'
                    : activeHandle === 'top' || activeHandle === 'bottom'
                    ? 'cursor-ns-resize'
                    : activeHandle === 'left' || activeHandle === 'right'
                    ? 'cursor-ew-resize'
                    : 'cursor-move'
                  : tool === "lasso" ? 'cursor-crosshair' : 'cursor-none'
              }`}
              style={{ maxHeight: 'calc(100vh - 200px)' }}
            />
            <BrushCursor
              canvasRef={displayCanvasRef}
              brushSize={brushSize}
              canvasWidth={CANVAS_WIDTH}
              visible={tool === "brush" || tool === "eraser"}
              color={mode === "mask" ? "rgba(59, 130, 246, 0.85)" : "rgba(255, 255, 255, 0.85)"}
            />
            <canvas ref={maskCanvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="hidden" />
            <canvas ref={sketchCanvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="hidden" />
            {overlayImageUrl && !isRefining && (
              <img
                src={overlayImageUrl}
                alt="Layer overlay"
                className="absolute inset-0 w-full h-full pointer-events-none"
                style={{ opacity: overlayOpacity ?? 0.4 }}
              />
            )}
          </div>
        )}

        {/* Floating save/cancel overlay inside canvas */}
        {hasPendingChanges && !isGenerating && !isRefining && (
          <div className="absolute bottom-3 right-3 flex gap-2 z-10">
            {mode === "sketch" && selectedRegion && (
              <>
                <button
                  onClick={handleCancelSelection}
                  className="w-9 h-9 rounded-full bg-card/90 backdrop-blur border border-border text-muted-foreground hover:text-destructive hover:border-destructive transition-colors flex items-center justify-center shadow-md"
                  title="Cancel selection"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  onClick={handleCopySelection}
                  className="w-9 h-9 rounded-full bg-card/90 backdrop-blur border border-border text-muted-foreground hover:text-accent-foreground transition-colors flex items-center justify-center shadow-md"
                  title="Duplicate selection"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              onClick={handleSave}
              disabled={isExporting}
              className="w-9 h-9 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center shadow-md"
              title="Save changes"
            >
              <Check className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

MaskEditor.displayName = "MaskEditor";
