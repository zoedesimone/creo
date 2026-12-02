import { CanvasSaveButton } from "@/components/CanvasSaveButton";
import { GeneratingOverlay } from "@/components/GeneratingOverlay";

interface StyleStageProps {
  currentImage: string | null;
  isApplying?: boolean;
  onSave?: () => void;
}

export const StyleStage = ({ currentImage, isApplying = false, onSave }: StyleStageProps) => {
  if (!currentImage) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Complete previous stages first</p>
      </div>
    );
  }

  return (
    <div className="relative h-full p-6 flex items-center justify-center">
      <div className="relative aspect-square h-full max-h-full">
        <img
          src={currentImage}
          alt="Current artwork"
          className="w-full h-full object-contain"
        />
        <GeneratingOverlay show={isApplying} label="Applying style..." />
      </div>
      {onSave && <CanvasSaveButton onClick={onSave} />}
    </div>
  );
};
