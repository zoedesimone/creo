import { Check } from "lucide-react";

export type WorkflowStage = 'thumbnailing' | 'refinement' | 'color' | 'lighting' | 'mood' | 'export';

// Maps internal stages to display phases
export type WorkflowPhase = 'layout' | 'editing' | 'style' | 'export';

export const EDITING_STAGES: WorkflowStage[] = ['refinement', 'color', 'lighting'];

export function getPhase(stage: WorkflowStage): WorkflowPhase {
  if (stage === 'thumbnailing') return 'layout';
  if (EDITING_STAGES.includes(stage)) return 'editing';
  if (stage === 'mood') return 'style';
  return 'export';
}

interface StageNavigatorProps {
  currentStage: WorkflowStage;
  completedStages: WorkflowStage[];
  onStageChange: (stage: WorkflowStage) => void;
}

const displayStages: { id: WorkflowPhase; label: string; internalDefault: WorkflowStage }[] = [
  { id: 'layout', label: 'Layout', internalDefault: 'thumbnailing' },
  { id: 'editing', label: 'Editing', internalDefault: 'refinement' },
  { id: 'style', label: 'Style', internalDefault: 'mood' },
  { id: 'export', label: 'Compose', internalDefault: 'export' },
];

export const StageNavigator = ({ currentStage, completedStages, onStageChange }: StageNavigatorProps) => {
  const currentPhase = getPhase(currentStage);

  const isPhaseCompleted = (phase: WorkflowPhase) => {
    if (phase === 'layout') return completedStages.includes('thumbnailing');
    if (phase === 'editing') return EDITING_STAGES.some(s => completedStages.includes(s));
    if (phase === 'style') return completedStages.includes('mood');
    if (phase === 'export') return completedStages.includes('export');
    return false;
  };

  return (
    <div className="border-b border-border bg-card">
      <div className="flex items-center justify-center gap-2 px-6 py-4">
        {displayStages.map((stage, index) => {
          const isCompleted = isPhaseCompleted(stage.id);
          const isCurrent = stage.id === currentPhase;

          return (
            <div key={stage.id} className="flex items-center">
              <button
                onClick={() => onStageChange(stage.internalDefault)}
                className={`flex items-center gap-2 px-4 py-2 rounded-full transition-all ${
                  isCurrent
                    ? 'bg-primary text-primary-foreground'
                    : isCompleted
                    ? 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }`}
              >
                {isCompleted && !isCurrent && (
                  <Check className="w-4 h-4" />
                )}
                <span className="text-sm font-medium">{stage.label}</span>
              </button>
              {index < displayStages.length - 1 && (
                <div className="w-8 h-0.5 bg-border mx-1" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
