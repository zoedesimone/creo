import { PromptBar } from "@/components/PromptBar";
import { ThumbnailGrid } from "@/components/ThumbnailGrid";
import { Button } from "@/components/ui/button";
import { AspectRatioSelector, type AspectRatio } from "@/components/AspectRatioSelector";
interface Thumbnail {
  id: string;
  url: string;
  viewpoint: string;
}
interface ThumbnailStageProps {
  thumbnails: Thumbnail[];
  selectedThumbnail: string | null;
  onGenerate: (prompt: string) => void;
  onSelectThumbnail: (id: string) => void;
  onGenerateMore: () => void;
  onNext: () => void;
  isGenerating: boolean;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
}
export const ThumbnailStage = ({
  thumbnails,
  selectedThumbnail,
  onGenerate,
  onSelectThumbnail,
  onGenerateMore,
  onNext,
  isGenerating,
  aspectRatio,
  onAspectRatioChange
}: ThumbnailStageProps) => {
  const hasThumbnails = thumbnails.length > 0;

  return <div className="flex flex-col h-full p-4 space-y-2">
      <div className="text-center space-y-1">
        <h2 className={`font-semibold ${hasThumbnails ? "text-xl" : "text-2xl"}`}>
          {hasThumbnails ? "Choose a layout" : "Generate Layout Thumbnails"}
        </h2>
        <p className="text-muted-foreground text-sm">
          {hasThumbnails
            ? "Select a viewpoint to continue"
            : "Describe your scene and we'll create multiple composition options from different viewpoints"}
        </p>
      </div>

      <div className="w-full max-w-2xl mx-auto space-y-2">
        <PromptBar onGenerate={onGenerate} isGenerating={isGenerating} />
        <div className="flex justify-center">
          <AspectRatioSelector value={aspectRatio} onChange={onAspectRatioChange} disabled={isGenerating} />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        <ThumbnailGrid thumbnails={thumbnails} selectedId={selectedThumbnail} onSelect={onSelectThumbnail} onGenerateMore={onGenerateMore} isGenerating={isGenerating} aspectRatio={aspectRatio} />
      </div>

      {selectedThumbnail && <div className="flex justify-end">
          


        </div>}
    </div>;
};