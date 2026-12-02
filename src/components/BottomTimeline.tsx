import { useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Grid, Sliders, Palette, Lightbulb, Sparkles, RefreshCw, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { type WorkflowStage } from "./StageNavigator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

export interface HistoryItem {
  id: string;
  url: string;
  fullUrl?: string;
  parentId?: string | null;
  isDiff?: boolean;
  prompt: string;
  timestamp: number;
  stage: WorkflowStage;
  version?: number;
  reasoning?: string;
  stageSettings?: import("@/types/stageHistory").StageSettingsSnapshot;
}

interface BottomTimelineProps {
  history: HistoryItem[];
  currentStage: WorkflowStage;
  currentId: string | null;
  onSelectImage: (item: HistoryItem) => void;
  onStageChange: (stage: WorkflowStage) => void;
  onDeleteImage?: (itemId: string) => void;
  canPropagate?: boolean;
  isPropagating?: boolean;
  onPropagate?: () => void;
  downstreamStages?: WorkflowStage[];
  propagationSelections?: Record<string, string>;
  onPropagationSelectionChange?: (stage: string, itemId: string) => void;
}

// Collapsed into 3 lanes: Layout, Editing, Style
type TimelineLane = 'layout' | 'editing' | 'style';

const EDITING_STAGES: WorkflowStage[] = ['refinement', 'color', 'lighting'];

const laneConfig: { id: TimelineLane; label: string; icon: typeof Grid; stages: WorkflowStage[] }[] = [
  { id: "layout", label: "Layout", icon: Grid, stages: ["thumbnailing"] },
  { id: "editing", label: "Editing", icon: Sliders, stages: ["refinement", "color", "lighting"] },
  { id: "style", label: "Style", icon: Sparkles, stages: ["mood"] },
];

const toolIcon: Record<WorkflowStage, typeof Sliders> = {
  refinement: Sliders,
  color: Palette,
  lighting: Lightbulb,
  thumbnailing: Grid,
  mood: Sparkles,
  export: Grid,
};

const stageLabels: Record<string, string> = {
  thumbnailing: "Layout",
  refinement: "Refine",
  color: "Color",
  lighting: "Lighting",
  mood: "Style",
};

function getLaneForStage(stage: WorkflowStage): TimelineLane {
  if (stage === 'thumbnailing') return 'layout';
  if (EDITING_STAGES.includes(stage)) return 'editing';
  return 'style';
}

export const BottomTimeline = ({
  history,
  currentStage,
  currentId,
  onSelectImage,
  onStageChange,
  onDeleteImage,
  canPropagate = false,
  isPropagating = false,
  onPropagate,
  downstreamStages = [],
  propagationSelections = {},
  onPropagationSelectionChange,
}: BottomTimelineProps) => {
  const [propagationMode, setPropagationMode] = useState<'off' | 'selecting'>('off');
  const [isExpanded, setIsExpanded] = useState(true);
  const [expandedLanes, setExpandedLanes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isPropagating || !canPropagate) {
      setPropagationMode('off');
    }
  }, [isPropagating, canPropagate]);

  const getLaneImages = (lane: typeof laneConfig[number]) => {
    const raw = history.filter((item) => lane.stages.includes(item.stage));
    const seen = new Map<string, HistoryItem>();
    for (const item of raw) {
      seen.set(item.url, item);
    }
    return Array.from(seen.values());
  };

  const MAX_VISIBLE = 5;
  const currentLane = getLaneForStage(currentStage);

  const toggleLaneExpanded = (laneId: string) => {
    setExpandedLanes(prev => ({ ...prev, [laneId]: !prev[laneId] }));
  };

  return (
    <div data-walkthrough="timeline" className="bg-card border-t border-border shrink-0 flex flex-col">
      {/* Toggle button + propagate action */}
      <div className="flex items-center justify-center gap-2 py-1">
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {isExpanded ? (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>Hide timeline</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>Show timeline</span>
            </>
          )}
        </button>

        {canPropagate && onPropagate && (
          isPropagating ? (
            <Button size="sm" variant="outline" disabled className="h-6 px-2 text-xs gap-1">
              <RefreshCw className="w-3 h-3 animate-spin" />
              Propagating...
            </Button>
          ) : propagationMode === 'selecting' ? (
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPropagationMode('off')}
                className="h-6 px-2 text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={() => {
                  onPropagate();
                  setPropagationMode('off');
                }}
                className="h-6 px-2 text-xs gap-1"
              >
                <Check className="w-3 h-3" />
                Confirm re-apply
              </Button>
            </div>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  data-walkthrough="propagate-button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-xs gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  Re-apply {downstreamStages.map(s => stageLabels[s] || s).join(" → ")}
                  <ChevronDown className="w-3 h-3 ml-0.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center">
                <DropdownMenuItem onClick={() => onPropagate()}>
                  Auto (use latest)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPropagationMode('selecting')}>
                  Choose versions…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        )}
      </div>

      {/* Timeline content */}
      {isExpanded && (
        <ScrollArea className="w-full">
          <div className="flex items-stretch gap-1 px-3 pb-3 min-w-max">
            {laneConfig.map((lane) => {
              const images = getLaneImages(lane);
              const isCurrent = lane.id === currentLane;
              const isDownstream = lane.stages.some(s => downstreamStages.includes(s));
              const Icon = lane.icon;
              const isEditingLane = lane.id === 'editing';

              return (
                <div
                  key={lane.id}
                  data-walkthrough={`timeline-${lane.id}`}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-colors ${
                    isCurrent
                      ? "bg-primary/10 border border-primary/30"
                      : isDownstream && propagationMode === 'selecting'
                      ? "bg-accent/5 border border-dashed border-accent/30"
                      : "bg-muted/30"
                  }`}
                >
                  {/* Lane icon label */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => onStageChange(lane.stages[0])}
                        className={`flex flex-col items-center gap-0.5 px-1 ${
                          isCurrent
                            ? "text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span className="text-[10px] font-medium leading-none">
                          {lane.label}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{lane.label}</TooltipContent>
                  </Tooltip>

                  {/* Image thumbnails */}
                  {images.length > 0 ? (
                    <div className="flex items-center gap-1">
                    {(() => {
                      const isLaneExpanded = expandedLanes[lane.id];
                      const hasMore = images.length > MAX_VISIBLE;
                      const visibleImages = isLaneExpanded ? images : images.slice(-MAX_VISIBLE);
                      const hiddenCount = images.length - MAX_VISIBLE;

                      return (
                        <>
                          {hasMore && !isLaneExpanded && (
                            <button
                              onClick={() => toggleLaneExpanded(lane.id)}
                              className="shrink-0 h-10 px-1.5 rounded border border-dashed border-border text-[9px] text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
                            >
                              +{hiddenCount}
                            </button>
                          )}
                          {visibleImages.map((item) => {
                            const isSelectableDownstream = propagationMode === 'selecting' && canPropagate && isDownstream && onPropagationSelectionChange;
                            const isSelected = propagationSelections[item.stage] === item.id;
                            const ToolBadgeIcon = isEditingLane ? toolIcon[item.stage] : null;

                            return (
                              <Tooltip key={item.id}>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={() => {
                                      if (isSelectableDownstream) {
                                        onPropagationSelectionChange(item.stage, item.id);
                                      } else {
                                        onSelectImage(item);
                                        if (item.stage !== currentStage) {
                                          onStageChange(item.stage);
                                        }
                                      }
                                    }}
                                    className={`group/thumb relative w-10 h-10 rounded overflow-hidden border-2 transition-all hover:scale-110 shrink-0 ${
                                      isSelected
                                        ? "border-primary ring-2 ring-primary/30 shadow-md"
                                        : currentId === item.id
                                        ? "border-primary shadow-md"
                                        : isSelectableDownstream
                                        ? "border-border hover:border-primary/50"
                                        : "border-transparent hover:border-primary/50"
                                    }`}
                                  >
                                    <img
                                      src={item.fullUrl || item.url}
                                      alt={item.prompt}
                                      className="w-full h-full object-cover"
                                    />
                                    {/* Tool badge for editing lane */}
                                    {ToolBadgeIcon && (
                                      <div className="absolute top-0 right-0 bg-background/80 rounded-bl p-0.5">
                                        <ToolBadgeIcon className="w-2.5 h-2.5 text-muted-foreground" />
                                      </div>
                                    )}
                                    {isSelected && (
                                      <div className="absolute inset-0 bg-primary/20 flex items-center justify-center">
                                        <Check className="w-4 h-4 text-primary-foreground drop-shadow" />
                                      </div>
                                    )}
                                    {/* Delete button on hover */}
                                    {onDeleteImage && images.length > 1 && (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onDeleteImage(item.id);
                                        }}
                                        className="absolute top-0 left-0 w-3.5 h-3.5 rounded-br bg-destructive/80 hover:bg-destructive flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity"
                                      >
                                        <X className="w-2 h-2 text-destructive-foreground" />
                                      </button>
                                    )}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-64">
                                  <p className="text-xs truncate">{item.prompt}</p>
                                  {isEditingLane && (
                                    <p className="text-[10px] text-muted-foreground">{stageLabels[item.stage] || item.stage}</p>
                                  )}
                                  {item.reasoning && (
                                    <p className="text-[10px] text-muted-foreground mt-1 line-clamp-3">{item.reasoning}</p>
                                  )}
                                </TooltipContent>
                              </Tooltip>
                            );
                          })}
                          {hasMore && isLaneExpanded && (
                            <button
                              onClick={() => toggleLaneExpanded(lane.id)}
                              className="shrink-0 h-10 px-1.5 rounded border border-dashed border-border text-[9px] text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
                            >
                              Less
                            </button>
                          )}
                        </>
                      );
                    })()}
                    </div>
                  ) : (
                    <div className="w-10 h-10 rounded border border-dashed border-border flex items-center justify-center shrink-0">
                      <span className="text-[9px] text-muted-foreground">—</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      )}
    </div>
  );
};
