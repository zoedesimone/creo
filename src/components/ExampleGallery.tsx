import { useState, useEffect, useMemo } from "react";
import { exampleWorkflows } from "@/data/exampleWorkflows";
import type { ExampleWorkflow } from "@/data/exampleWorkflows";
import type { WorkflowStage } from "@/components/StageNavigator";

const STAGE_LABELS: Record<WorkflowStage, string> = {
  thumbnailing: "Layout",
  refinement: "Refine",
  color: "Color",
  lighting: "Lighting",
  mood: "Style",
  export: "Export",
};

function getOnePerStage(workflow: ExampleWorkflow) {
  const map = new Map<WorkflowStage, { imageUrl: string; stage: WorkflowStage }>();
  for (const s of workflow.stages) {
    map.set(s.stage, { imageUrl: s.imageUrl, stage: s.stage });
  }
  return Array.from(map.values());
}

interface CyclingCardProps {
  workflow: ExampleWorkflow;
  onClick: () => void;
  disabled: boolean;
}

const CyclingCard = ({ workflow, onClick, disabled }: CyclingCardProps) => {
  const frames = useMemo(() => getOnePerStage(workflow), [workflow]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (frames.length <= 1) return;
    const id = setInterval(() => setIndex(i => (i + 1) % frames.length), 2000);
    return () => clearInterval(id);
  }, [frames.length]);

  const current = frames[index];

  return (
    <button
      onClick={() => !disabled && onClick()}
      disabled={disabled}
      className="group relative w-48 aspect-[3/4] rounded-xl overflow-hidden border-2 border-transparent transition-all duration-300 hover:scale-[1.03] hover:border-primary hover:shadow-lg hover:shadow-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none"
    >
      {/* Stacked images with crossfade */}
      {frames.map((frame, i) => (
        <img
          key={frame.stage}
          src={frame.imageUrl}
          alt={workflow.title}
          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
          style={{ opacity: i === index ? 1 : 0 }}
        />
      ))}

      {/* Stage label pill */}
      <div className="absolute top-2 left-2 z-10">
        <span className="px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-medium backdrop-blur-sm">
          {STAGE_LABELS[current.stage] ?? current.stage}
        </span>
      </div>

      {/* Gradient overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
      {/* Title */}
      <div className="absolute bottom-0 left-0 right-0 p-3">
        <p className="text-sm font-semibold text-white leading-tight">
          {workflow.prompt}
        </p>
      </div>
    </button>
  );
};

interface ExampleGalleryProps {
  onSelectExample: (workflowId: string) => void;
  disabled: boolean;
}

export const ExampleGallery = ({ onSelectExample, disabled }: ExampleGalleryProps) => {
  return (
    <div className="w-full space-y-4">
      <div className="text-center">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
          See what's possible
        </h2>
      </div>

      <div className="flex justify-center gap-3 px-1">
        {exampleWorkflows
          .filter(w => !w.stages.some(s => s.imageUrl === "/placeholder.svg"))
          .map((workflow) => (
            <CyclingCard
              key={workflow.id}
              workflow={workflow}
              onClick={() => onSelectExample(workflow.id)}
              disabled={disabled}
            />
          ))}
      </div>
    </div>
  );
};
