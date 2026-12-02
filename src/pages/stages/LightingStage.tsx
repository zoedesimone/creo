import { LightingEditor, type LightSource, type RegionSelection } from "@/components/LightingEditor";
import { CanvasSaveButton } from "@/components/CanvasSaveButton";
import { GeneratingOverlay } from "@/components/GeneratingOverlay";

interface LightingStageProps {
  currentImage: string | null;
  lightSources: LightSource[];
  activeLightId: string;
  onLightSourcesChange: (sources: LightSource[]) => void;
  onActiveLightChange: (id: string) => void;
  isApplying?: boolean;
  onSave?: () => void;
  regionSelectMode?: boolean;
  onRegionSelected?: (region: RegionSelection) => void;
}

export const LightingStage = ({
  currentImage,
  lightSources,
  activeLightId,
  onLightSourcesChange,
  onActiveLightChange,
  isApplying = false,
  onSave,
  regionSelectMode,
  onRegionSelected,
}: LightingStageProps) => {
  if (!currentImage) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Complete the previous stage first</p>
      </div>
    );
  }

  return (
    <div className="relative h-full p-6 flex items-center justify-center">
      <div className="relative h-full w-full flex items-center justify-center">
        <LightingEditor
          imageUrl={currentImage}
          lightSources={lightSources}
          activeLightId={activeLightId}
          onLightSourcesChange={onLightSourcesChange}
          onActiveLightChange={onActiveLightChange}
          regionSelectMode={regionSelectMode}
          onRegionSelected={onRegionSelected}
        />
        <GeneratingOverlay show={isApplying} label="Applying lighting..." />
      </div>
      {onSave && <CanvasSaveButton onClick={onSave} />}
    </div>
  );
};
