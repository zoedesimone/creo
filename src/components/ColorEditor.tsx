import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from "react";
import { Check, X, Copy } from "lucide-react";
import { BrushCursor } from "@/components/BrushCursor";
import { toast } from "sonner";

interface Stroke {
  color: string;
  points: { x: number; y: number }[];
  size: number;
  isEraser?: boolean;
}

interface SelectedRegion {
  boundaryPath: { x: number; y: number }[];
  imageData: ImageData;
  boundingBox: { x: number; y: number; width: number; height: number };
  position: { x: number; y: number };
  scale: number;
  rotation: number;
}

export interface ColorEditorHandle {
  autocomplete: () => void;
  saveState: () => void;
  applyMaskColors: () => void;
  undo: () => void;
  redo: () => void;
  flushAutoSave: () => string | null;
  hasMaskStrokes: boolean;
}

interface ColorEditorProps {
  imageUrl: string | null;
  mode: "mask" | "color";
  tool: "brush" | "eraser" | "lasso" | "move";
  brushSize: number;
  overlayImageUrl?: string;
  overlayOpacity?: number;
  onToolChange?: (tool: "brush" | "eraser" | "lasso" | "move") => void;
  onMaskComplete: (maskDataUrl: string) => void;
  onColorComplete: (colorDataUrl: string) => void;
  onAutocomplete: (colorDataUrl: string, maskDataUrl: string, palette: string[], hasUserStrokes: boolean) => void;
  onApplyColors: (imageDataUrl: string, maskDataUrl: string, palette: string[]) => void;
  onSaveState?: (compositeDataUrl: string, colorDiffDataUrl: string) => void;
  onAutoSave?: (compositeDataUrl: string) => void;
  initialColorLayer?: string | null;
  onCanUndoChange?: (canUndo: boolean) => void;
  onCanRedoChange?: (canRedo: boolean) => void;
  isProcessing?: boolean;
  selectedPalette: string[];
  selectedColor: string;
  onColorChange: (color: string) => void;
}

export const ColorEditor = forwardRef<ColorEditorHandle, ColorEditorProps>(({ 
  imageUrl, 
  mode,
  tool,
  brushSize,
  overlayImageUrl,
  overlayOpacity,
  onToolChange,
  onMaskComplete, 
  onColorComplete, 
  onAutocomplete,
  onApplyColors,
  onSaveState,
  onAutoSave,
  initialColorLayer,
  onCanUndoChange,
  onCanRedoChange,
  isProcessing = false,
  selectedPalette,
  selectedColor,
  onColorChange
}, ref) => {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [maskStrokes, setMaskStrokes] = useState<Array<{ points: { x: number; y: number }[]; size: number }>>([]);
  const [colorRedoStack, setColorRedoStack] = useState<Stroke[]>([]);
  const [maskRedoStack, setMaskRedoStack] = useState<Array<{ points: { x: number; y: number }[]; size: number }>>([]);
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartPos, setDragStartPos] = useState<{ x: number; y: number } | null>(null);
  const [activeHandle, setActiveHandle] = useState<string | null>(null);
  const [transformStart, setTransformStart] = useState<{ x: number; y: number; scale: number; rotation: number; centerX: number; centerY: number; initialRotationAngle?: number } | null>(null);
  const [lassoPoints, setLassoPoints] = useState<{ x: number; y: number }[]>([]);

  // Clear active lasso selection when leaving transform mode.
  // This includes switching from move -> lasso/brush/eraser/mask tool.
  useEffect(() => {
    if (tool !== "move" && selectedRegion) {
      setSelectedRegion(null);
      setActiveHandle(null);
      setTransformStart(null);
      setDragStartPos(null);
      setIsDragging(false);
      setLassoPoints([]);
    }
  }, [tool, selectedRegion]);

  const imgRef = useRef<HTMLImageElement>(null);
  const colorCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawing = useRef(false);

  const CANVAS_WIDTH = 1024;
  const CANVAS_HEIGHT = 1024;

  // Initialize canvases
  useEffect(() => {
    if (!imageUrl) return;
    
    const colorCanvas = colorCanvasRef.current;
    const maskCanvas = maskCanvasRef.current;
    const displayCanvas = displayCanvasRef.current;
    const img = imgRef.current;
    
    if (!colorCanvas || !maskCanvas || !displayCanvas || !img) return;
    
    colorCanvas.width = CANVAS_WIDTH;
    colorCanvas.height = CANVAS_HEIGHT;
    maskCanvas.width = CANVAS_WIDTH;
    maskCanvas.height = CANVAS_HEIGHT;
    displayCanvas.width = CANVAS_WIDTH;
    displayCanvas.height = CANVAS_HEIGHT;

    const colorCtx = colorCanvas.getContext("2d");
    if (colorCtx) {
      colorCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    const maskCtx = maskCanvas.getContext("2d");
    if (maskCtx) {
      maskCtx.fillStyle = "white";
      maskCtx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    img.crossOrigin = "anonymous";
    img.onload = () => {
      renderComposite();
    };
    img.src = imageUrl;
  }, [imageUrl]);

  // Restore color diff layer when re-opening a saved color layer
  useEffect(() => {
    if (!initialColorLayer) return;
    const colorCanvas = colorCanvasRef.current;
    const ctx = colorCanvas?.getContext("2d");
    if (!ctx || !colorCanvas) return;
    const diffImg = new Image();
    diffImg.crossOrigin = "anonymous";
    diffImg.onload = () => {
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.drawImage(diffImg, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      renderComposite();
    };
    diffImg.src = initialColorLayer;
  }, [initialColorLayer]);

  useEffect(() => {
    renderComposite();
  }, [strokes, maskStrokes, mode]);

  // Report undo/redo capability
  useEffect(() => {
    const canUndo = mode === "color" ? strokes.length > 0 : maskStrokes.length > 0;
    onCanUndoChange?.(canUndo);
  }, [strokes.length, maskStrokes.length, mode, onCanUndoChange]);

  useEffect(() => {
    const canRedo = mode === "color" ? colorRedoStack.length > 0 : maskRedoStack.length > 0;
    onCanRedoChange?.(canRedo);
  }, [colorRedoStack.length, maskRedoStack.length, mode, onCanRedoChange]);

  const renderComposite = () => {
    const colorCanvas = colorCanvasRef.current;
    const displayCanvas = displayCanvasRef.current;
    const img = imgRef.current;
    
    if (!colorCanvas || !displayCanvas || !img || !img.complete) return;

    const displayCtx = displayCanvas.getContext("2d");
    if (!displayCtx) return;

    displayCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    if (mode === "color") {
      displayCtx.globalAlpha = 1.0;
      displayCtx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      displayCtx.globalAlpha = 0.6;
      displayCtx.drawImage(colorCanvas, 0, 0);
      displayCtx.globalAlpha = 1.0;

      // Draw selected region if exists
      if (selectedRegion) {
        drawSelectionOverlay(displayCtx);
      }

      // Draw lasso path while drawing
      if (tool === "lasso" && lassoPoints.length > 1) {
        displayCtx.strokeStyle = "rgba(0, 150, 255, 0.8)";
        displayCtx.lineWidth = 2;
        displayCtx.setLineDash([5, 5]);
        displayCtx.beginPath();
        lassoPoints.forEach((p, i) => {
          if (i === 0) displayCtx.moveTo(p.x, p.y);
          else displayCtx.lineTo(p.x, p.y);
        });
        displayCtx.closePath();
        displayCtx.stroke();
        displayCtx.setLineDash([]);
      }
    } else {
      // Mask mode: show base image + color layer, then mask overlay on top
      displayCtx.globalAlpha = 1.0;
      displayCtx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      const colorCanvas2 = colorCanvasRef.current;
      if (colorCanvas2) {
        displayCtx.globalAlpha = 0.6;
        displayCtx.drawImage(colorCanvas2, 0, 0);
        displayCtx.globalAlpha = 1.0;
      }
      // Draw mask strokes as blue overlay
      for (const s of maskStrokes) {
        displayCtx.globalCompositeOperation = "source-over";
        displayCtx.strokeStyle = "rgba(0, 98, 255, 0.5)";
        displayCtx.lineWidth = s.size;
        displayCtx.lineJoin = "round";
        displayCtx.lineCap = "round";
        displayCtx.beginPath();
        for (let i = 0; i < s.points.length; i++) {
          const p = s.points[i];
          if (i === 0) displayCtx.moveTo(p.x, p.y);
          else displayCtx.lineTo(p.x, p.y);
        }
        displayCtx.stroke();
      }
    }
  };

  const drawSelectionOverlay = (dctx: CanvasRenderingContext2D) => {
    if (!selectedRegion) return;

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

    dctx.save();
    dctx.translate(centerX, centerY);
    dctx.rotate(rotation * Math.PI / 180);
    dctx.scale(scale, scale);
    dctx.translate(-boundingBox.width / 2, -boundingBox.height / 2);
    dctx.drawImage(tempCanvas, 0, 0);
    dctx.restore();

    // Bounding box
    dctx.strokeStyle = "rgba(0, 150, 255, 0.8)";
    dctx.lineWidth = 2;
    dctx.setLineDash([5, 5]);
    dctx.strokeRect(position.x, position.y, scaledWidth, scaledHeight);
    dctx.setLineDash([]);

    // Handles
    const handleSize = 8;
    const rotationHandleOffset = 30;

    dctx.fillStyle = "white";
    dctx.strokeStyle = "rgba(0, 150, 255, 1)";
    dctx.lineWidth = 2;

    const corners = [
      { x: position.x, y: position.y },
      { x: position.x + scaledWidth, y: position.y },
      { x: position.x, y: position.y + scaledHeight },
      { x: position.x + scaledWidth, y: position.y + scaledHeight },
    ];
    corners.forEach(c => {
      dctx.fillRect(c.x - handleSize / 2, c.y - handleSize / 2, handleSize, handleSize);
      dctx.strokeRect(c.x - handleSize / 2, c.y - handleSize / 2, handleSize, handleSize);
    });

    const edges = [
      { x: position.x + scaledWidth / 2, y: position.y },
      { x: position.x + scaledWidth, y: position.y + scaledHeight / 2 },
      { x: position.x + scaledWidth / 2, y: position.y + scaledHeight },
      { x: position.x, y: position.y + scaledHeight / 2 },
    ];
    edges.forEach(e => {
      dctx.fillRect(e.x - handleSize / 2, e.y - handleSize / 2, handleSize, handleSize);
      dctx.strokeRect(e.x - handleSize / 2, e.y - handleSize / 2, handleSize, handleSize);
    });

    // Rotation handle
    const rotateHandle = { x: position.x + scaledWidth / 2, y: position.y - rotationHandleOffset };
    dctx.beginPath();
    dctx.arc(rotateHandle.x, rotateHandle.y, handleSize / 2, 0, Math.PI * 2);
    dctx.fill();
    dctx.stroke();
    dctx.beginPath();
    dctx.moveTo(rotateHandle.x, rotateHandle.y + handleSize / 2);
    dctx.lineTo(position.x + scaledWidth / 2, position.y);
    dctx.stroke();

    // Info label
    dctx.fillStyle = "rgba(0, 0, 0, 0.7)";
    dctx.fillRect(position.x, position.y - 40, 120, 30);
    dctx.fillStyle = "white";
    dctx.font = "12px sans-serif";
    dctx.fillText(`Scale: ${(scale * 100).toFixed(0)}%`, position.x + 5, position.y - 25);
    dctx.fillText(`Rotation: ${rotation.toFixed(0)}°`, position.x + 5, position.y - 10);
  };

  const getCanvasCoordinates = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_WIDTH / rect.width;
    const scaleY = CANVAS_HEIGHT / rect.height;
    
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const getHandleAtPosition = (pos: { x: number; y: number }, region: SelectedRegion): string | null => {
    const { position, boundingBox, scale } = region;
    const scaledWidth = boundingBox.width * scale;
    const scaledHeight = boundingBox.height * scale;
    const handleSize = 12;
    const rotationHandleOffset = 30;

    const rotateHandle = { x: position.x + scaledWidth / 2, y: position.y - rotationHandleOffset };
    if (Math.hypot(pos.x - rotateHandle.x, pos.y - rotateHandle.y) < handleSize) return 'rotate';

    const corners = [
      { name: 'top-left', x: position.x, y: position.y },
      { name: 'top-right', x: position.x + scaledWidth, y: position.y },
      { name: 'bottom-left', x: position.x, y: position.y + scaledHeight },
      { name: 'bottom-right', x: position.x + scaledWidth, y: position.y + scaledHeight },
    ];
    for (const c of corners) {
      if (Math.abs(pos.x - c.x) < handleSize && Math.abs(pos.y - c.y) < handleSize) return c.name;
    }

    const edgeHandles = [
      { name: 'top', x: position.x + scaledWidth / 2, y: position.y },
      { name: 'right', x: position.x + scaledWidth, y: position.y + scaledHeight / 2 },
      { name: 'bottom', x: position.x + scaledWidth / 2, y: position.y + scaledHeight },
      { name: 'left', x: position.x, y: position.y + scaledHeight / 2 },
    ];
    for (const e of edgeHandles) {
      if (Math.abs(pos.x - e.x) < handleSize && Math.abs(pos.y - e.y) < handleSize) return e.name;
    }

    if (pos.x >= position.x && pos.x <= position.x + scaledWidth &&
        pos.y >= position.y && pos.y <= position.y + scaledHeight) return 'move';

    return null;
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoordinates(e);
    if (!coords) return;

    // Handle move tool with existing selection
    if (tool === "move" && selectedRegion) {
      const handle = getHandleAtPosition(coords, selectedRegion);
      if (handle) {
        const { position, boundingBox, scale, rotation } = selectedRegion;
        const scaledWidth = boundingBox.width * scale;
        const scaledHeight = boundingBox.height * scale;
        const centerX = position.x + scaledWidth / 2;
        const centerY = position.y + scaledHeight / 2;

        setActiveHandle(handle);
        const initialRotationAngle = handle === 'rotate'
          ? Math.atan2(coords.y - centerY, coords.x - centerX) * 180 / Math.PI
          : undefined;
        setTransformStart({ x: coords.x, y: coords.y, scale, rotation, centerX, centerY, initialRotationAngle });

        if (handle === 'move') {
          setIsDragging(true);
          setDragStartPos({ x: coords.x - position.x, y: coords.y - position.y });
        }
      }
      return;
    }

    // Handle lasso tool
    if (tool === "lasso" && mode === "color") {
      isDrawing.current = true;
      setLassoPoints([coords]);
      return;
    }

    isDrawing.current = true;

    if (mode === "color") {
      setColorRedoStack([]); // New stroke clears redo
      setStrokes([...strokes, { color: selectedColor, points: [coords], size: brushSize, isEraser: tool === "eraser" }]);
    } else {
      setMaskRedoStack([]); // New stroke clears redo
      setMaskStrokes([...maskStrokes, { points: [coords], size: brushSize }]);
    }
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoordinates(e);
    if (!coords) return;

    // Handle transform
    if (activeHandle && selectedRegion && transformStart) {
      if (activeHandle === 'move' && dragStartPos) {
        setSelectedRegion({
          ...selectedRegion,
          position: { x: coords.x - dragStartPos.x, y: coords.y - dragStartPos.y },
        });
      } else if (activeHandle === 'rotate') {
        const currentAngle = Math.atan2(coords.y - transformStart.centerY, coords.x - transformStart.centerX) * 180 / Math.PI;
        const deltaAngle = currentAngle - (transformStart.initialRotationAngle || 0);
        setSelectedRegion({ ...selectedRegion, rotation: transformStart.rotation + deltaAngle });
      } else if (activeHandle.includes('-')) {
        const startDist = Math.hypot(transformStart.x - transformStart.centerX, transformStart.y - transformStart.centerY);
        const currentDist = Math.hypot(coords.x - transformStart.centerX, coords.y - transformStart.centerY);
        const newScale = transformStart.scale * (currentDist / startDist);
        if (newScale > 0.1 && newScale < 5) {
          const { boundingBox } = selectedRegion;
          const newW = boundingBox.width * newScale;
          const newH = boundingBox.height * newScale;
          setSelectedRegion({
            ...selectedRegion,
            scale: newScale,
            position: { x: transformStart.centerX - newW / 2, y: transformStart.centerY - newH / 2 },
          });
        }
      }
      renderComposite();
      // Re-draw selection overlay after composite
      const displayCtx = displayCanvasRef.current?.getContext("2d");
      if (displayCtx && selectedRegion) drawSelectionOverlay(displayCtx);
      return;
    }

    if (!isDrawing.current) return;

    // Handle lasso drawing
    if (tool === "lasso" && mode === "color") {
      setLassoPoints(prev => [...prev, coords]);
      renderComposite();
      return;
    }

    if (mode === "color") {
      const lastStroke = strokes[strokes.length - 1];
      if (lastStroke) {
        lastStroke.points.push(coords);
        drawColorStroke(lastStroke);
      }
    } else {
      const lastStroke = maskStrokes[maskStrokes.length - 1];
      if (lastStroke) {
        lastStroke.points.push(coords);
        drawMaskStroke(lastStroke);
      }
    }

    renderComposite();
  };

  // Debounced auto-save: keep current image reference only (do not bake color strokes into base)
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      const img = imgRef.current;
      if (!img || !onAutoSave) return;

      // Important: never auto-bake color layer into base image while editing.
      // Persisting color edits happens via explicit save / stage transition save.
      onAutoSave(img.src);
    }, 1500);
  }, [onAutoSave]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  const stopDrawing = () => {
    // Complete lasso selection
    if (isDrawing.current && tool === "lasso" && mode === "color" && lassoPoints.length > 2) {
      extractColorSelection(lassoPoints);
    }

    // Auto-export mask when user finishes drawing mask strokes
    if (isDrawing.current && mode === "mask" && maskStrokes.length > 0) {
      const maskCanvas = maskCanvasRef.current;
      if (maskCanvas) {
        const maskDataUrl = maskCanvas.toDataURL("image/png");
        onMaskComplete(maskDataUrl);
      }
    }

    const wasDrawing = isDrawing.current;
    isDrawing.current = false;
    setIsDragging(false);
    setDragStartPos(null);
    setActiveHandle(null);
    setTransformStart(null);
    setLassoPoints([]);

    // Auto-save only refreshes the current base reference; color layer stays non-destructive
    if (wasDrawing) {
      scheduleAutoSave();
    }
  };

  const extractColorSelection = (points: { x: number; y: number }[]) => {
    const colorCanvas = colorCanvasRef.current;
    if (!colorCanvas) return;

    const ctx = colorCanvas.getContext("2d");
    if (!ctx) return;

    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const minX = Math.floor(Math.min(...xs));
    const minY = Math.floor(Math.min(...ys));
    const maxX = Math.ceil(Math.max(...xs));
    const maxY = Math.ceil(Math.max(...ys));
    const width = maxX - minX;
    const height = maxY - minY;

    // Extract selected region from color canvas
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
    tempCtx.drawImage(colorCanvas, -minX, -minY);
    tempCtx.restore();

    const imageData = tempCtx.getImageData(0, 0, width, height);

    // Erase the selected area from the color canvas
    ctx.save();
    ctx.beginPath();
    points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.globalCompositeOperation = "destination-out";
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

    onToolChange?.("move");
    toast.success("Color selection created! Drag to move.");
  };

  const handleApplySelection = () => {
    if (!selectedRegion) return;
    const colorCanvas = colorCanvasRef.current;
    if (!colorCanvas) return;
    const ctx = colorCanvas.getContext("2d");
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
    onToolChange?.("brush");
    renderComposite();
    toast.success("Selection applied!");
  };

  const handleCancelSelection = () => {
    if (!selectedRegion) return;
    const colorCanvas = colorCanvasRef.current;
    if (!colorCanvas) return;
    const ctx = colorCanvas.getContext("2d");
    if (!ctx) return;

    // Put back original pixels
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
    onToolChange?.("brush");
    renderComposite();
    toast.info("Selection cancelled");
  };

  const handleCopySelection = () => {
    if (!selectedRegion) return;
    const colorCanvas = colorCanvasRef.current;
    if (!colorCanvas) return;
    const ctx = colorCanvas.getContext("2d");
    if (!ctx) return;

    // Commit current selection at its position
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

    // Create duplicate offset by 20px
    setSelectedRegion({
      ...selectedRegion,
      position: { x: position.x + 20, y: position.y + 20 },
    });

    renderComposite();
    toast.success("Selection duplicated!");
  };

  const drawColorStroke = (stroke: Stroke) => {
    const canvas = colorCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx || stroke.points.length < 2) return;

    ctx.save();
    
    if (stroke.isEraser) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = 1.0;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = stroke.color;
      ctx.globalAlpha = 0.5;
      ctx.filter = "blur(2px)";
    }

    ctx.lineWidth = stroke.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  };

  const drawMaskStroke = (stroke: { points: { x: number; y: number }[]; size: number }) => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx || stroke.points.length < 2) return;

    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = stroke.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  };

  const handleUndo = () => {
    if (mode === "color" && strokes.length > 0) {
      const removedStroke = strokes[strokes.length - 1];
      setColorRedoStack(prev => [...prev, removedStroke]);
      const newStrokes = strokes.slice(0, -1);
      setStrokes(newStrokes);
      const canvas = colorCanvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        newStrokes.forEach(s => drawColorStroke(s));
      }
    } else if (mode === "mask" && maskStrokes.length > 0) {
      const removedStroke = maskStrokes[maskStrokes.length - 1];
      setMaskRedoStack(prev => [...prev, removedStroke]);
      const newMaskStrokes = maskStrokes.slice(0, -1);
      setMaskStrokes(newMaskStrokes);
      const canvas = maskCanvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        newMaskStrokes.forEach(s => drawMaskStroke(s));
      }
    }
  };

  const handleRedo = () => {
    if (mode === "color" && colorRedoStack.length > 0) {
      const redoStroke = colorRedoStack[colorRedoStack.length - 1];
      setColorRedoStack(prev => prev.slice(0, -1));
      const newStrokes = [...strokes, redoStroke];
      setStrokes(newStrokes);
      drawColorStroke(redoStroke);
    } else if (mode === "mask" && maskRedoStack.length > 0) {
      const redoStroke = maskRedoStack[maskRedoStack.length - 1];
      setMaskRedoStack(prev => prev.slice(0, -1));
      const newMaskStrokes = [...maskStrokes, redoStroke];
      setMaskStrokes(newMaskStrokes);
      drawMaskStroke(redoStroke);
    }
  };

  const handleAutocomplete = () => {
    const colorCanvas = colorCanvasRef.current;
    const img = imgRef.current;
    if (!colorCanvas || !img) { toast.error("Canvas not ready"); return; }

    const compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = CANVAS_WIDTH;
    compositeCanvas.height = CANVAS_HEIGHT;
    const compositeCtx = compositeCanvas.getContext("2d");
    if (!compositeCtx) return;

    compositeCtx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    compositeCtx.globalAlpha = 1.0;
    compositeCtx.drawImage(colorCanvas, 0, 0);
    
    const combinedDataUrl = compositeCanvas.toDataURL("image/png");

    // If mask strokes exist, export the mask canvas with featherMask sanitization
    let maskDataUrl = "";
    if (maskStrokes.length > 0 && maskCanvasRef.current) {
      // Sanitize mask: force RGB to white, preserve alpha only
      const sanitizedCanvas = document.createElement("canvas");
      sanitizedCanvas.width = CANVAS_WIDTH;
      sanitizedCanvas.height = CANVAS_HEIGHT;
      const sanCtx = sanitizedCanvas.getContext("2d")!;
      sanCtx.drawImage(maskCanvasRef.current, 0, 0);
      const imgData = sanCtx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      for (let i = 0; i < imgData.data.length; i += 4) {
        imgData.data[i] = 255;     // R
        imgData.data[i + 1] = 255; // G
        imgData.data[i + 2] = 255; // B
        // Alpha preserved as-is
      }
      sanCtx.putImageData(imgData, 0, 0);
      // Apply subtle feather blur
      const blurCanvas = document.createElement("canvas");
      blurCanvas.width = CANVAS_WIDTH;
      blurCanvas.height = CANVAS_HEIGHT;
      const blurCtx = blurCanvas.getContext("2d")!;
      blurCtx.filter = "blur(2px)";
      blurCtx.drawImage(sanitizedCanvas, 0, 0);
      maskDataUrl = blurCanvas.toDataURL("image/png");
    }

    // Detect if user has painted any color strokes by checking for non-transparent pixels
    const colorCtx = colorCanvas.getContext("2d");
    let hasUserStrokes = false;
    if (colorCtx) {
      const imgData = colorCtx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      for (let i = 3; i < imgData.data.length; i += 4) {
        if (imgData.data[i] > 0) { hasUserStrokes = true; break; }
      }
      // NOTE: We no longer generate an auto-mask for user strokes.
      // Instead, we send the composite (sketch + strokes) to the AI with NO mask,
      // letting it color the entire image while naturally respecting user color intent.
      // This eliminates hard boundary artifacts between user-painted and AI-filled regions.
    }

    onAutocomplete(combinedDataUrl, maskDataUrl, selectedPalette, hasUserStrokes);
  };

  const handleSaveState = () => {
    const colorCanvas = colorCanvasRef.current;
    const img = imgRef.current;
    if (!colorCanvas || !img) { toast.error("Canvas not ready"); return; }

    const compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = CANVAS_WIDTH;
    compositeCanvas.height = CANVAS_HEIGHT;
    const compositeCtx = compositeCanvas.getContext("2d");
    if (!compositeCtx) return;

    compositeCtx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    compositeCtx.globalAlpha = 0.6;
    compositeCtx.drawImage(colorCanvas, 0, 0);
    
    const compositeUrl = compositeCanvas.toDataURL("image/png");

    // Export raw color layer as a separate diff for non-destructive restore
    const colorDiffUrl = colorCanvas.toDataURL("image/png");

    if (onSaveState) {
      onSaveState(compositeUrl, colorDiffUrl);
      toast.success("State saved");
    }
  };

  const handleApplyMaskColors = () => {
    const maskCanvas = maskCanvasRef.current;
    const img = imgRef.current;
    if (!maskCanvas || !img) return;
    const maskDataUrl = maskCanvas.toDataURL("image/png");
    const imageDataUrl = img.src;
    onApplyColors(imageDataUrl, maskDataUrl, selectedPalette);
  };

  useImperativeHandle(ref, () => ({
    autocomplete: handleAutocomplete,
    saveState: handleSaveState,
    applyMaskColors: handleApplyMaskColors,
    undo: handleUndo,
    redo: handleRedo,
    flushAutoSave: (): string | null => {
      const colorCanvas = colorCanvasRef.current;
      const img = imgRef.current;
      if (!colorCanvas || !img) return null;

      const compositeCanvas = document.createElement("canvas");
      compositeCanvas.width = CANVAS_WIDTH;
      compositeCanvas.height = CANVAS_HEIGHT;
      const compositeCtx = compositeCanvas.getContext("2d");
      if (!compositeCtx) return null;

      compositeCtx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      compositeCtx.globalAlpha = 0.6;
      compositeCtx.drawImage(colorCanvas, 0, 0);
      compositeCtx.globalAlpha = 1.0;

      const dataUrl = compositeCanvas.toDataURL("image/png");
      onAutoSave?.(dataUrl);
      return dataUrl;
    },
    hasMaskStrokes: maskStrokes.length > 0,
  }));

  // Re-render selection overlay when it changes
  useEffect(() => {
    if (selectedRegion && mode === "color") {
      renderComposite();
      const displayCtx = displayCanvasRef.current?.getContext("2d");
      if (displayCtx) drawSelectionOverlay(displayCtx);
    }
  }, [selectedRegion]);

  const hasPendingSelection = !!selectedRegion;

  const showBrushCursor = tool === "brush" || tool === "eraser";

  const getCursorClass = () => {
    if (tool === "move" && selectedRegion) {
      if (activeHandle === 'rotate') return 'cursor-alias';
      if (activeHandle?.includes('top-left') || activeHandle?.includes('bottom-right')) return 'cursor-nwse-resize';
      if (activeHandle?.includes('top-right') || activeHandle?.includes('bottom-left')) return 'cursor-nesw-resize';
      if (activeHandle === 'top' || activeHandle === 'bottom') return 'cursor-ns-resize';
      if (activeHandle === 'left' || activeHandle === 'right') return 'cursor-ew-resize';
      return 'cursor-move';
    }
    if (showBrushCursor) return 'cursor-none';
    return 'cursor-crosshair';
  };

  if (!imageUrl) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">No image loaded</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="relative flex-1 overflow-hidden flex items-center justify-center">
        <div className="relative">
          <img
            ref={imgRef}
            alt="Current"
            className="select-none pointer-events-none max-w-full h-auto invisible"
            style={{ maxHeight: "calc(100vh - 200px)", maxWidth: "100%" }}
          />
          <canvas
            ref={displayCanvasRef}
            className={`absolute inset-0 w-full h-full ${getCursorClass()}`}
            onMouseDown={startDrawing}
            onMouseMove={draw}
            onMouseUp={stopDrawing}
            onMouseLeave={stopDrawing}
          />
          <BrushCursor
            canvasRef={displayCanvasRef}
            brushSize={brushSize}
            canvasWidth={CANVAS_WIDTH}
            visible={showBrushCursor}
            color={mode === "mask" ? "rgba(59, 130, 246, 0.85)" : selectedColor === "#ffffff" ? "rgba(0, 0, 0, 0.7)" : selectedColor}
          />
          {overlayImageUrl && !isProcessing && (
            <img
              src={overlayImageUrl}
              alt="Layer overlay"
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ opacity: overlayOpacity ?? 0.4 }}
            />
          )}
        </div>
        <canvas ref={colorCanvasRef} className="hidden" />
        <canvas ref={maskCanvasRef} className="hidden" />

        {/* Floating canvas actions for lasso selection */}
        {hasPendingSelection && (
          <div className="absolute bottom-3 right-3 flex gap-2 z-10">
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
            <button
              onClick={handleApplySelection}
              className="w-9 h-9 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center shadow-md"
              title="Apply selection"
            >
              <Check className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

ColorEditor.displayName = "ColorEditor";
