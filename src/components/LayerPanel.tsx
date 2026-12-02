import { Eye, EyeOff, Sliders, Palette, Lightbulb, Sparkles, Image, Trash2, Grid, type LucideIcon } from "lucide-react";
import { useState, useCallback } from "react";
import { Slider } from "@/components/ui/slider";
import { type WorkflowStage } from "./StageNavigator";

const stageIcons: Record<WorkflowStage, LucideIcon> = {
  thumbnailing: Grid,
  refinement: Sliders,
  color: Palette,
  lighting: Lightbulb,
  mood: Sparkles,
  export: Image,
};

const stageLabels: Record<WorkflowStage, string> = {
  thumbnailing: "Viewpoint",
  refinement: "Sketch",
  color: "Color",
  lighting: "Lighting",
  mood: "Finish",
  export: "Compose",
};

/** Fixed display order for edit groups (top→bottom = newest concept on top) */
const EDIT_GROUP_ORDER: WorkflowStage[] = ['mood', 'lighting', 'color', 'refinement'];

export interface LayerState {
  visible: boolean;
  opacity: number;
}

/** Keyed by history item ID */
export type LayerVisibility = Record<string, LayerState>;

export interface LayerItem {
  id: string;
  stage: WorkflowStage;
  label: string;
  thumbnailUrl: string | null;
  description?: string;
}

interface LayerPanelProps {
  conceptPrompt?: string;
  layers: LayerItem[];
  visibility: LayerVisibility;
  activeLayerId?: string;
  activeStage?: WorkflowStage;
  previewImageUrl?: string;
  overlayOpacity?: number;
  onOverlayOpacityChange?: (opacity: number) => void;
  onPreviewHover?: (hovering: boolean) => void;
  onVisibilityChange: (id: string, state: LayerState) => void;
  onLayerSelect?: (id: string, stage: WorkflowStage) => void;
  onDeleteLayer?: (id: string) => void;
}

export const LayerPanel = ({ conceptPrompt, layers, visibility, activeLayerId, activeStage, previewImageUrl, overlayOpacity = 40, onOverlayOpacityChange, onPreviewHover, onVisibilityChange, onLayerSelect, onDeleteLayer }: LayerPanelProps) => {
  const activeLayers = layers.filter(l => l.thumbnailUrl);
  const [expandedLayerId, setExpandedLayerId] = useState<string | null>(null);

  const handleLayerClick = useCallback((id: string, stage: WorkflowStage) => {
    if (expandedLayerId === id) {
      setExpandedLayerId(null);
      return;
    }
    setExpandedLayerId(id);
    onLayerSelect?.(id, stage);
  }, [expandedLayerId, onLayerSelect]);

  // Get latest layer per stage
  const latestPerStage: Record<string, LayerItem> = {};
  for (const layer of activeLayers) {
    latestPerStage[layer.stage] = layer; // last one wins (latest)
  }

  const viewpointLayer = latestPerStage['thumbnailing'];

  if (activeLayers.length === 0 && !conceptPrompt) {
    return (
      <div className="text-center py-6">
        <p className="text-xs text-muted-foreground">No layers yet. Complete stages to see layers here.</p>
      </div>
    );
  }

  const renderLayerRow = (layer: LayerItem) => {
    const { id, stage, thumbnailUrl, description, label } = layer;
    const state = visibility[id] || { visible: true, opacity: 100 };
    const isExpanded = expandedLayerId === id;
    const isActive = id === activeLayerId;
    const isViewpoint = stage === 'thumbnailing';
    const Icon = stageIcons[stage];

    return (
      <div
        key={id}
        className={`group px-2 py-1.5 cursor-pointer transition-colors overflow-hidden ${isActive ? 'bg-primary/10 border-l-2 border-l-primary' : 'hover:bg-muted/30'}`}
        onClick={() => handleLayerClick(id, stage)}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Icon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <div className="w-6 h-6 rounded overflow-hidden border border-border shrink-0">
            <img src={thumbnailUrl!} alt={label} className="w-full h-full object-cover" />
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onVisibilityChange(id, { ...state, visible: !state.visible });
            }}
            className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
          >
            {state.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
          </button>
          <span className="text-[10px] font-medium truncate flex-1 min-w-0">
            {label}
          </span>
          {onDeleteLayer && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDeleteLayer(id);
              }}
              className="shrink-0 text-muted-foreground hover:text-destructive transition-colors opacity-0 group-hover:opacity-100 ml-auto"
              title="Delete layer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
        {isExpanded && description && (
          <div
            className="pt-1 pl-8 pr-1 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <p className="text-[9px] text-muted-foreground line-clamp-2">{description}</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div data-walkthrough="layer-panel" className="flex flex-col gap-px">
      {/* Preview pane — shown when editing an earlier layer */}
      {previewImageUrl && (
        <div className="px-2 py-2 border-b border-border/50">
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-medium mb-1 block">Latest result</span>
          <img
            src={previewImageUrl}
            alt="Latest result preview"
            className="w-full rounded border border-border object-contain cursor-pointer transition-shadow hover:ring-2 hover:ring-primary/40"
            style={{ maxHeight: 120 }}
            onMouseEnter={() => onPreviewHover?.(true)}
            onMouseLeave={() => onPreviewHover?.(false)}
          />
          {onOverlayOpacityChange && (
            <div className="flex items-center gap-2 mt-1.5">
              <span className="text-[9px] text-muted-foreground shrink-0">Overlay</span>
              <Slider
                value={[overlayOpacity]}
                min={0}
                max={100}
                step={5}
                onValueChange={([v]) => onOverlayOpacityChange(v)}
                className="flex-1"
              />
              <span className="text-[9px] text-muted-foreground tabular-nums w-6 text-right">{overlayOpacity}%</span>
            </div>
          )}
        </div>
      )}
      {/* Edit stage layers in fixed order (top→bottom): Style → Lighting → Color → Refine */}
      {EDIT_GROUP_ORDER.map(stage => {
        const layer = latestPerStage[stage];
        if (!layer) return null;
        return renderLayerRow(layer);
      })}

      {/* Viewpoint layer — at the bottom of the stack */}
      {viewpointLayer && (
        <div className="border-t border-border/50 mt-0.5">
          {renderLayerRow(viewpointLayer)}
        </div>
      )}

      {/* Concept layer — always at the very bottom */}
      {conceptPrompt && (
        <div className="px-2 py-2 bg-muted/60 border-t border-border mt-1">
          <span className="text-[10px] font-mono text-muted-foreground line-clamp-2">
            concept: "{conceptPrompt}"
          </span>
        </div>
      )}
    </div>
  );
};
