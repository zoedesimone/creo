import { MaskEditor, type MaskEditorHandle } from "@/components/MaskEditor";
import { CanvasSaveButton } from "@/components/CanvasSaveButton";
import { GeneratingOverlay } from "@/components/GeneratingOverlay";
import { useState, useRef, useImperativeHandle, forwardRef } from "react";

export interface RefinementStageHandle {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  flushAutoSave: () => string | null;
}

interface RefinementStageProps {
  currentImage: string | null;
  maskDataUrl: string | null;
  originalPrompt: string;
  isRefining: boolean;
  isUpscaling: boolean;
  overlayImageUrl?: string;
  overlayOpacity?: number;
  mode: "mask" | "sketch";
  tool: "brush" | "eraser" | "lasso" | "move";
  brushSize: number;
  wholeImageSelected?: boolean;
  onModeChange: (mode: "mask" | "sketch") => void;
  onToolChange: (tool: "brush" | "eraser" | "lasso" | "move") => void;
  onMaskComplete: (maskUrl: string) => void;
  onRefine: (prompt: string) => void;
  onApplyVariation: (imageUrl: string) => void;
  onSketchComplete: (sketchUrl: string) => void;
  onAutoSave?: (sketchUrl: string) => void;
  onHighRes: () => void;
  onCleanupLines: () => void;
  onSave?: () => void;
  onNext: () => void;
  onCanUndoChange?: (canUndo: boolean) => void;
  onCanRedoChange?: (canRedo: boolean) => void;
}

export const RefinementStage = forwardRef<RefinementStageHandle, RefinementStageProps>(({
  currentImage,
  maskDataUrl,
  originalPrompt,
  isRefining,
  isUpscaling,
  overlayImageUrl,
  overlayOpacity,
  mode,
  tool,
  brushSize,
  wholeImageSelected = false,
  onModeChange,
  onToolChange,
  onMaskComplete,
  onSketchComplete,
  onAutoSave,
  onCleanupLines,
  onSave,
  onCanUndoChange,
  onCanRedoChange,
}, ref) => {
  const maskEditorRef = useRef<MaskEditorHandle>(null);

  useImperativeHandle(ref, () => ({
    undo: () => maskEditorRef.current?.undo(),
    redo: () => maskEditorRef.current?.redo(),
    canUndo: maskEditorRef.current?.canUndo ?? false,
    canRedo: maskEditorRef.current?.canRedo ?? false,
    flushAutoSave: () => maskEditorRef.current?.flushAutoSave() ?? null,
  }));

  if (!currentImage) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Generate thumbnails first to start refining</p>
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center h-full p-6">
      <div className="relative h-full w-full flex items-center justify-center">
        {isRefining && (
          <>
            <img
              src={currentImage}
              alt="Refining preview"
              className="absolute inset-0 w-full h-full object-contain rounded-xl"
            />
            <GeneratingOverlay show={true} label="Refining..." />
          </>
        )}
        <div className={isRefining ? "opacity-0 pointer-events-none" : ""}>
          <MaskEditor
            ref={maskEditorRef}
            imageUrl={currentImage}
            mode={mode}
            tool={tool}
            brushSize={brushSize}
            overlayImageUrl={overlayImageUrl}
            overlayOpacity={overlayOpacity}
            onModeChange={onModeChange}
            onToolChange={onToolChange}
            onMaskComplete={onMaskComplete}
            onSketchComplete={onSketchComplete}
            onAutoSave={onAutoSave}
            onCleanupLines={onCleanupLines}
            isGenerating={false}
            isRefining={isRefining}
            onCanUndoChange={onCanUndoChange}
            onCanRedoChange={onCanRedoChange}
          />
          {wholeImageSelected && !isRefining && (
            <div className="absolute inset-0 bg-blue-400/20 rounded-xl pointer-events-none border-2 border-blue-400/40" />
          )}
        </div>
      </div>
      {onSave && <CanvasSaveButton onClick={onSave} />}
    </div>
  );
});

RefinementStage.displayName = "RefinementStage";
