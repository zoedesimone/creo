import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { WorkflowStage } from "@/components/StageNavigator";

interface HistoryItem {
  id: string;
  url: string;
  prompt: string;
  timestamp: number;
  stage: WorkflowStage;
}

interface ExportStageProps {
  history: HistoryItem[];
  selectedImages: {
    thumbnailing: HistoryItem | null;
    refinement: HistoryItem | null;
    color: HistoryItem | null;
    lighting: HistoryItem | null;
  };
  onSelectImage: (stage: WorkflowStage, item: HistoryItem) => void;
  onGenerateComposite: () => void;
  isGenerating: boolean;
  finalComposite: string | null;
  onContinueEditing: (stage: WorkflowStage) => void;
}

export const ExportStage = ({
  history,
  selectedImages,
  onSelectImage,
  onGenerateComposite,
  isGenerating,
  finalComposite,
  onContinueEditing
}: ExportStageProps) => {
  const stages: { key: WorkflowStage; label: string }[] = [
    { key: 'thumbnailing', label: 'Layout' },
    { key: 'refinement', label: 'Refine' },
    { key: 'color', label: 'Color' },
    { key: 'lighting', label: 'Lighting' },
  ];

  const getStageImages = (stage: WorkflowStage) => {
    return history.filter(item => item.stage === stage);
  };

  const handleDownload = (imageUrl: string) => {
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = `composite-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const allStagesSelected = stages.every(stage => selectedImages[stage.key] !== null);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 p-4 border-b">
        <h2 className="text-xl font-semibold mb-1">Create Final Composite</h2>
        <p className="text-sm text-muted-foreground">
          Select one image from each creative stage to combine into a high-resolution final piece
        </p>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* 5-Column Grid */}
          <div className="grid grid-cols-5 gap-3">
            {stages.map(({ key, label }) => {
              const stageImages = getStageImages(key);
              const selected = selectedImages[key];

              return (
                <div key={key} className="flex flex-col space-y-2">
                  <h3 className="text-sm font-medium text-center">{label}</h3>
                  
                  {/* Large Selected Image */}
                  {selected ? (
                    <div className="rounded-lg overflow-hidden border-2 border-primary">
                      <img
                        src={selected.url}
                        alt={label}
                        className="w-full aspect-square object-cover"
                      />
                    </div>
                  ) : (
                    <div className="border-2 border-dashed rounded-lg aspect-square flex items-center justify-center">
                      <p className="text-xs text-muted-foreground text-center px-2">No selection</p>
                    </div>
                  )}

                  {/* Scrollable Thumbnails */}
                  {stageImages.length === 0 ? (
                    <div className="border rounded-lg p-3 text-center">
                      <p className="text-xs text-muted-foreground mb-2">No images yet</p>
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => onContinueEditing(key)}
                        className="text-xs h-auto p-0"
                      >
                        Go to stage
                      </Button>
                    </div>
                  ) : (
                    <ScrollArea className="h-80 border rounded-lg">
                      <div className="p-2 space-y-3">
                        {/* Group by iterations - for now just show all */}
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">Iterations</p>
                          <div className="grid grid-cols-3 gap-1">
                            {stageImages.map((item) => (
                              <button
                                key={item.id}
                                onClick={() => onSelectImage(key, item)}
                                className={`rounded overflow-hidden border transition-all hover:scale-105 ${
                                  selected?.id === item.id
                                    ? 'border-primary border-2'
                                    : 'border-border hover:border-primary/50'
                                }`}
                              >
                                <img
                                  src={item.url}
                                  alt={item.prompt}
                                  className="w-full aspect-square object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </ScrollArea>
                  )}
                </div>
              );
            })}

            {/* 5th Column: Composite */}
            <div className="flex flex-col space-y-2">
              <h3 className="text-sm font-medium text-center">Composite</h3>
              
              {finalComposite ? (
                <>
                  <div className="rounded-lg overflow-hidden border-2 border-primary">
                    <img
                      src={finalComposite}
                      alt="Final composite"
                      className="w-full aspect-square object-cover"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Button onClick={() => handleDownload(finalComposite)} size="sm" className="w-full">
                      <Download className="w-3 h-3 mr-1" />
                      Download
                    </Button>
                    <Button onClick={() => onContinueEditing('mood')} variant="outline" size="sm" className="w-full">
                      Continue Editing
                    </Button>
                  </div>
                </>
              ) : (
                <div className="border-2 border-dashed rounded-lg aspect-square flex items-center justify-center">
                  <p className="text-xs text-muted-foreground text-center px-2">Generate composite</p>
                </div>
              )}
            </div>
          </div>

          {/* Generate Button */}
          <div className="flex justify-center pt-6">
            <Button
              onClick={onGenerateComposite}
              disabled={!allStagesSelected || isGenerating}
              size="lg"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : (
                'Generate High-Res Composite'
              )}
            </Button>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
};
