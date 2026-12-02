import { forwardRef } from "react";
import { ColorEditor, type ColorEditorHandle } from "@/components/ColorEditor";
import { CanvasSaveButton } from "@/components/CanvasSaveButton";
import { GeneratingOverlay } from "@/components/GeneratingOverlay";
import type { EditorMode, ToolType } from "@/components/LeftToolbar";

interface ColorStageProps {
  currentImage: string | null;
  mode: EditorMode;
  tool: ToolType;
  brushSize: number;
  overlayImageUrl?: string;
  overlayOpacity?: number;
  onToolChange: (tool: ToolType) => void;
  onMaskComplete: (maskUrl: string) => void;
  onColorComplete: (colorUrl: string) => void;
  onAutocomplete: (colorDataUrl: string, maskDataUrl: string, palette: string[], hasUserStrokes: boolean) => void;
  onApplyColors: (imageDataUrl: string, maskDataUrl: string, palette: string[]) => void;
  onSaveState: (compositeDataUrl: string, colorDiffDataUrl: string) => void;
  onAutoSave?: (compositeDataUrl: string) => void;
  initialColorLayer?: string | null;
  onCanUndoChange?: (canUndo: boolean) => void;
  onCanRedoChange?: (canRedo: boolean) => void;
  isProcessing: boolean;
  selectedPalette: string[];
  selectedColor: string;
  onColorChange: (color: string) => void;
  onSave?: () => void;
}

export const ColorStage = forwardRef<ColorEditorHandle, ColorStageProps>(({
  currentImage,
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
  isProcessing,
  selectedPalette,
  selectedColor,
  onColorChange,
  onSave,
}, ref) => {
  if (!currentImage) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Complete refinement first to start coloring</p>
      </div>
    );
  }

  const colorMode = mode === "mask" ? "mask" : "color";

  return (
    <div className="relative h-full p-6 flex items-center justify-center">
      <div className="relative h-full w-full flex items-center justify-center">
        <ColorEditor
          ref={ref}
          imageUrl={currentImage}
          mode={colorMode}
          tool={tool}
          brushSize={brushSize}
          overlayImageUrl={overlayImageUrl}
          overlayOpacity={overlayOpacity}
          onToolChange={onToolChange}
          onMaskComplete={onMaskComplete}
          onColorComplete={onColorComplete}
          onAutocomplete={onAutocomplete}
          onApplyColors={onApplyColors}
          onSaveState={onSaveState}
          onAutoSave={onAutoSave}
          initialColorLayer={initialColorLayer}
          onCanUndoChange={onCanUndoChange}
          onCanRedoChange={onCanRedoChange}
          isProcessing={isProcessing}
          selectedPalette={selectedPalette}
          selectedColor={selectedColor}
          onColorChange={onColorChange}
        />
        <GeneratingOverlay show={isProcessing} label="Applying colors..." />
      </div>
      {onSave && <CanvasSaveButton onClick={onSave} disabled={isProcessing} />}
    </div>
  );
});

ColorStage.displayName = "ColorStage";
