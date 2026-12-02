import { useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Check } from "lucide-react";
import type { WorkflowStage } from "@/components/StageNavigator";
import type { HistoryItem } from "@/components/BottomTimeline";

const stageLabels: Record<string, string> = {
  refinement: "Refine",
  color: "Color",
  lighting: "Lighting",
  mood: "Style",
};

interface PropagationPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  downstreamStages: WorkflowStage[];
  history: HistoryItem[];
  onConfirm: (selections: Record<WorkflowStage, HistoryItem>) => void;
}

export const PropagationPicker = ({
  open,
  onOpenChange,
  downstreamStages,
  history,
  onConfirm,
}: PropagationPickerProps) => {
  // Group history items by downstream stage
  const stageItems = useMemo(() => {
    const map: Partial<Record<WorkflowStage, HistoryItem[]>> = {};
    for (const stage of downstreamStages) {
      const items = history.filter((h) => h.stage === stage);
      if (items.length > 0) map[stage] = items;
    }
    return map;
  }, [downstreamStages, history]);

  // Default: auto-select the latest item per stage
  const [selections, setSelections] = useState<Record<string, string>>(() => {
    const defaults: Record<string, string> = {};
    for (const stage of downstreamStages) {
      const items = history.filter((h) => h.stage === stage);
      if (items.length > 0) {
        defaults[stage] = items[items.length - 1].id;
      }
    }
    return defaults;
  });

  // Reset selections when dialog opens
  const handleOpenChange = (o: boolean) => {
    if (o) {
      const defaults: Record<string, string> = {};
      for (const stage of downstreamStages) {
        const items = history.filter((h) => h.stage === stage);
        if (items.length > 0) {
          defaults[stage] = items[items.length - 1].id;
        }
      }
      setSelections(defaults);
    }
    onOpenChange(o);
  };

  const handleConfirm = () => {
    const result: Record<string, HistoryItem> = {};
    for (const [stage, itemId] of Object.entries(selections)) {
      const item = history.find((h) => h.id === itemId);
      if (item) result[stage] = item;
    }
    onConfirm(result as Record<WorkflowStage, HistoryItem>);
  };

  const hasSelections = Object.keys(selections).length > 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Choose versions to re-apply</DialogTitle>
          <DialogDescription>
            Select which version from each stage to propagate onto the current image.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {downstreamStages.map((stage) => {
            const items = stageItems[stage];
            const selectedId = selections[stage];
            const hasItems = items && items.length > 0;

            return (
              <div key={stage}>
                <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">
                  {stageLabels[stage] || stage}{" "}
                  <span className="text-muted-foreground/60 normal-case font-normal">
                    {hasItems
                      ? `(${items.length} version${items.length > 1 ? "s" : ""})`
                      : "(no previous version — will be skipped)"}
                  </span>
                </p>
                {hasItems ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    {items.map((item) => (
                      <Tooltip key={item.id}>
                        <TooltipTrigger asChild>
                          <button
                            onClick={() =>
                              setSelections((prev) => ({ ...prev, [stage]: item.id }))
                            }
                            className={`relative w-14 h-14 rounded-md overflow-hidden border-2 transition-all hover:scale-105 shrink-0 ${
                              selectedId === item.id
                                ? "border-primary ring-2 ring-primary/30"
                                : "border-border hover:border-primary/50"
                            }`}
                          >
                            <img
                              src={item.url}
                              alt={item.prompt}
                              className="w-full h-full object-cover"
                            />
                            {selectedId === item.id && (
                              <div className="absolute inset-0 bg-primary/20 flex items-center justify-center">
                                <Check className="w-4 h-4 text-primary-foreground drop-shadow" />
                              </div>
                            )}
                            {item.version && (
                              <span className="absolute top-0 right-0 bg-primary text-primary-foreground text-[8px] px-0.5 rounded-bl font-bold leading-tight">
                                v{item.version}
                              </span>
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-48">
                          <p className="text-xs truncate">{item.prompt}</p>
                        </TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="w-14 h-14 rounded-md border border-dashed border-border flex items-center justify-center shrink-0">
                      <span className="text-[10px] text-muted-foreground">—</span>
                    </div>
                    <span className="text-xs text-muted-foreground italic">Will be skipped</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleConfirm} disabled={!hasSelections}>
            Re-apply selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
