import { Paintbrush, Eraser, Lasso, Square, Sparkles, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";

export type ToolType = "brush" | "eraser" | "lasso" | "move";
export type EditorMode = "mask" | "sketch";

interface LeftToolbarProps {
  mode: EditorMode;
  tool: ToolType;
  brushSize: number;
  onModeChange: (mode: EditorMode) => void;
  onToolChange: (tool: ToolType) => void;
  onBrushSizeChange: (size: number) => void;
  onCleanup?: () => void;
  isRefining: boolean;
  disabled: boolean;
  drawingEnabled?: boolean;
  layersContent?: React.ReactNode;
  layersOpen?: boolean;
  onLayersToggle?: () => void;
}

// Tools that support brush sizing
const SIZEABLE_TOOLS: ToolType[] = ["brush", "eraser"];

const ToolButton = ({
  active,
  disabled,
  onClick,
  icon: Icon,
  label,
  description,
  showSizeSlider,
  brushSize,
  onBrushSizeChange,
  sliderMin,
  sliderMax,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  description: string;
  showSizeSlider: boolean;
  brushSize: number;
  onBrushSizeChange: (size: number) => void;
  sliderMin: number;
  sliderMax: number;
}) => (
  <div className="relative group/tool">
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={active ? "default" : "ghost"}
          size="icon"
          className="w-9 h-9"
          onClick={onClick}
          disabled={disabled}
        >
          <Icon className="w-4 h-4" />
        </Button>
      </TooltipTrigger>
      {!showSizeSlider && (
        <TooltipContent side="right" className="max-w-[200px]">
          <p className="font-semibold text-xs">{label}</p>
          <p className="text-xs text-muted-foreground font-normal">{description}</p>
        </TooltipContent>
      )}
    </Tooltip>

    {/* Horizontal size slider popout */}
    {showSizeSlider && (
      <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 z-50 flex items-center gap-2 bg-card border border-border rounded-lg px-3 py-1.5 shadow-lg min-w-[140px]">
        <Slider
          value={[brushSize]}
          onValueChange={(v) => onBrushSizeChange(v[0])}
          min={sliderMin}
          max={sliderMax}
          step={1}
          className="flex-1"
        />
        <span className="text-[10px] text-muted-foreground font-medium w-6 text-right tabular-nums">
          {brushSize}
        </span>
      </div>
    )}
  </div>
);

export const LeftToolbar = ({
  mode,
  tool,
  brushSize,
  onModeChange,
  onToolChange,
  onBrushSizeChange,
  onCleanup,
  isRefining,
  disabled,
  drawingEnabled = true,
  layersContent,
  layersOpen = false,
  onLayersToggle,
}: LeftToolbarProps) => {
  const isBrushActive = drawingEnabled && mode === "sketch" && tool === "brush";
  const isEraserActive = drawingEnabled && tool === "eraser";
  const isLassoActive = drawingEnabled && mode === "sketch" && tool === "lasso";
  const isMaskActive = drawingEnabled && mode === "mask" && tool === "brush";

  const sketchMin = 10;
  const sketchMax = 100;
  const maskMin = 50;
  const maskMax = 200;

  return (
    <div data-walkthrough="toolbar" className="w-12 bg-card border-r border-border flex flex-col items-center py-3 gap-1 shrink-0">
      {/* Sketch brush */}
      <ToolButton
        active={isBrushActive}
        disabled={disabled}
        onClick={() => { onModeChange("sketch"); onToolChange("brush"); }}
        icon={Paintbrush}
        label="Sketch"
        description="Draw freehand strokes on the canvas"
        showSizeSlider={isBrushActive && !disabled}
        brushSize={brushSize}
        onBrushSizeChange={onBrushSizeChange}
        sliderMin={sketchMin}
        sliderMax={sketchMax}
      />

      {/* Eraser */}
      <ToolButton
        active={isEraserActive}
        disabled={disabled}
        onClick={() => onToolChange("eraser")}
        icon={Eraser}
        label="Eraser"
        description="Remove strokes or mask regions"
        showSizeSlider={isEraserActive && !disabled}
        brushSize={brushSize}
        onBrushSizeChange={onBrushSizeChange}
        sliderMin={mode === "sketch" ? sketchMin : maskMin}
        sliderMax={mode === "sketch" ? sketchMax : maskMax}
      />

      {/* Lasso */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={isLassoActive ? "default" : "ghost"}
            size="icon"
            className="w-9 h-9"
            onClick={() => { onModeChange("sketch"); onToolChange("lasso"); }}
            disabled={disabled}
          >
            <Lasso className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-[200px]">
          <p className="font-semibold text-xs">Lasso</p>
          <p className="text-xs text-muted-foreground font-normal">Draw a freeform selection to move or delete regions</p>
        </TooltipContent>
      </Tooltip>

      {/* Separator */}
      <div className="w-6 h-px bg-border my-2" />

      {/* Mask & Prompt */}
      <ToolButton
        active={isMaskActive}
        disabled={disabled}
        onClick={() => { onModeChange("mask"); onToolChange("brush"); }}
        icon={Square}
        label="Mask & Prompt"
        description="Paint a mask area, then use a prompt to regenerate that region"
        showSizeSlider={isMaskActive && !disabled}
        brushSize={brushSize}
        onBrushSizeChange={onBrushSizeChange}
        sliderMin={maskMin}
        sliderMax={maskMax}
      />


      {/* Separator */}
      <div className="w-6 h-px bg-border my-2" />

      {/* Cleanup */}
      {onCleanup && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="w-9 h-9"
              onClick={onCleanup}
              disabled={isRefining || disabled}
            >
              <Sparkles className="w-4 h-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right" className="max-w-[200px]">
            <p className="font-semibold text-xs">Clean Up</p>
            <p className="text-xs text-muted-foreground font-normal">AI-clean rough annotations to match the image's visual style</p>
          </TooltipContent>
        </Tooltip>
      )}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Layers toggle */}
      {onLayersToggle && (
        <div className="relative">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={layersOpen ? "default" : "ghost"}
                size="icon"
                className="w-9 h-9"
                onClick={onLayersToggle}
              >
                <Layers className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            {!layersOpen && (
              <TooltipContent side="right" className="max-w-[200px]">
                <p className="font-semibold text-xs">Layers</p>
                <p className="text-xs text-muted-foreground font-normal">Toggle visibility of each stage layer</p>
              </TooltipContent>
            )}
          </Tooltip>

          {/* Layers popout panel */}
          {layersOpen && layersContent && (
            <div className="absolute left-full bottom-0 ml-0 z-50 w-64 bg-card border border-border rounded-tr-lg rounded-br-lg shadow-lg animate-in slide-in-from-left-2 duration-150">
              <div className="px-3 py-2 border-b border-border">
                <h3 className="text-xs font-semibold">Layers</h3>
              </div>
              <ScrollArea className="max-h-[70vh] h-auto w-full overflow-hidden" type="always">
                {layersContent}
              </ScrollArea>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
