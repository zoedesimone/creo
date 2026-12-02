import { MoodSelector } from "@/components/MoodSelector";
import { Button } from "@/components/ui/button";

interface MoodStageProps {
  currentImage: string | null;
  moodSettings: { preset?: string; custom?: string; palette?: string[] } | null;
  moodPreviews: Record<string, string>;
  isGeneratingPreviews: boolean;
  isApplying: boolean;
  aiSuggestedMoods: Array<{id: string, label: string, description: string, colors: string[]}>;
  isGeneratingMoodSuggestions: boolean;
  onApplyPreset: (preset: string, description?: string, colors?: string[]) => void;
  onApplyCustom: (description: string, palette?: string[]) => void;
  onNext: () => void;
}

export const MoodStage = ({ 
  currentImage, 
  moodSettings,
  moodPreviews,
  isGeneratingPreviews,
  isApplying,
  aiSuggestedMoods,
  isGeneratingMoodSuggestions,
  onApplyPreset,
  onApplyCustom,
  onNext 
}: MoodStageProps) => {
  const hasMoodApplied = moodSettings !== null;

  return (
    <div className="flex h-full">
      <div className="w-1/3 border-r border-border p-6 flex flex-col">
        <div className="mb-6">
          <h3 className="text-lg font-semibold mb-2">Current Image</h3>
          <p className="text-sm text-muted-foreground mb-4">
            This is your sketch before mood is applied
          </p>
        </div>
        
        {currentImage ? (
          <div className="flex-1 flex items-center justify-center">
            <img 
              src={currentImage} 
              alt="Current sketch" 
              className="max-w-full max-h-full rounded-lg border-2 border-border object-contain"
            />
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-muted-foreground">No image available</p>
          </div>
        )}
      </div>

      <div className="flex-1 p-6 overflow-auto">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-semibold mb-2">Add Mood & Color</h2>
            <p className="text-muted-foreground">
              Transform your sketch with color palettes and emotional atmosphere
            </p>
          </div>

          <MoodSelector
            onSelectPreset={onApplyPreset}
            onSelectCustom={onApplyCustom}
            currentMood={moodSettings}
            moodPreviews={moodPreviews}
            isGeneratingPreviews={isGeneratingPreviews}
            isApplying={isApplying}
            aiSuggestedMoods={aiSuggestedMoods}
            isGeneratingMoodSuggestions={isGeneratingMoodSuggestions}
          />

          {hasMoodApplied && !isApplying && (
            <div className="flex justify-center mt-8 pt-6 border-t">
              <Button onClick={onNext} size="lg">
                Next: Lighting →
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
