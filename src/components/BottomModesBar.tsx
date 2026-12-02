import { Grid, Sliders, Sparkles, Image, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type WorkflowStage, getPhase, type WorkflowPhase } from "./StageNavigator";

interface BottomModesBarProps {
  currentStage: WorkflowStage;
  completedStages: WorkflowStage[];
  onStageChange: (stage: WorkflowStage) => void;
}

const modes: { id: WorkflowPhase; internalDefault: WorkflowStage; label: string; icon: typeof Grid }[] = [
  { id: "layout", internalDefault: "thumbnailing", label: "Layout", icon: Grid },
  { id: "editing", internalDefault: "refinement", label: "Editing", icon: Sliders },
  { id: "style", internalDefault: "mood", label: "Finish", icon: Sparkles },
  { id: "export", internalDefault: "export", label: "Compose", icon: Image },
];

export const BottomModesBar = ({
  currentStage,
  completedStages,
  onStageChange,
}: BottomModesBarProps) => {
  const currentPhase = getPhase(currentStage);

  return (
    <div className="h-12 bg-card border-t border-border flex items-center justify-center gap-1 px-4 shrink-0">
      {modes.map((mode) => {
        const isCurrent = mode.id === currentPhase;
        const isCompleted = mode.id === 'editing'
          ? ['refinement', 'color', 'lighting'].some(s => completedStages.includes(s as WorkflowStage))
          : completedStages.includes(mode.internalDefault);
        const Icon = mode.icon;

        return (
          <Button
            key={mode.id}
            variant={isCurrent ? "default" : "ghost"}
            size="sm"
            onClick={() => onStageChange(mode.internalDefault)}
            className={`gap-1.5 px-3 h-8 text-xs ${
              isCurrent
                ? ""
                : isCompleted
                ? "text-primary"
                : "text-muted-foreground"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {mode.label}
            {isCompleted && !isCurrent && (
              <Check className="w-3 h-3 ml-0.5" />
            )}
          </Button>
        );
      })}
    </div>
  );
};
