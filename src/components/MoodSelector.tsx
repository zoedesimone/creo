import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";

interface MoodPreset {
  id: string;
  label: string;
  description: string;
  colors: string[];
}

const moodPresets: MoodPreset[] = [
  {
    id: "airy-primary",
    label: "Airy + Primary",
    description: "Bright, optimistic with bold primary colors",
    colors: ["#FF4444", "#4444FF", "#FFDD44", "#FFFFFF"],
  },
  {
    id: "candlelit",
    label: "Candlelit Room",
    description: "Warm, intimate with golden amber tones",
    colors: ["#8B4513", "#FF8C00", "#FFD700", "#2C1810"],
  },
  {
    id: "rainy-afternoon",
    label: "Rainy Afternoon",
    description: "Cool, contemplative with muted blues",
    colors: ["#4A7C7E", "#6B8E8F", "#A8C5C7", "#5F7F8F"],
  },
  {
    id: "fluorescent-classroom",
    label: "Fluorescent Classroom",
    description: "Bright, clinical with cool white tones",
    colors: ["#E8F4F8", "#B8E6D5", "#FFFFFF", "#C5E1E8"],
  },
];

interface MoodSelectorProps {
  onSelectPreset: (preset: string, description?: string, colors?: string[]) => void;
  onSelectCustom: (description: string, palette?: string[]) => void;
  currentMood: { preset?: string; custom?: string; palette?: string[] } | null;
  moodPreviews: Record<string, string>;
  isGeneratingPreviews: boolean;
  isApplying: boolean;
  aiSuggestedMoods: Array<{id: string, label: string, description: string, colors: string[]}>;
  isGeneratingMoodSuggestions: boolean;
}

export const MoodSelector = ({
  onSelectPreset,
  onSelectCustom,
  currentMood,
  moodPreviews,
  isGeneratingPreviews,
  isApplying,
  aiSuggestedMoods,
  isGeneratingMoodSuggestions,
}: MoodSelectorProps) => {
  const [customDescription, setCustomDescription] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<string | null>(
    currentMood?.preset || null
  );

  const handlePresetClick = (presetId: string) => {
    setSelectedPreset(presetId);
  };

  const handleApplyPreset = () => {
    if (selectedPreset) {
      const selectedMood = moodsToDisplay.find(m => m.id === selectedPreset);
      onSelectPreset(
        selectedPreset, 
        selectedMood?.description,
        selectedMood?.colors
      );
    }
  };

  const handleApplyCustom = () => {
    if (customDescription.trim()) {
      onSelectCustom(customDescription);
    }
  };

  // Use AI suggestions if available, otherwise fall back to presets
  const moodsToDisplay = aiSuggestedMoods && aiSuggestedMoods.length > 0 ? aiSuggestedMoods : moodPresets;
  const isLoading = isGeneratingMoodSuggestions || isGeneratingPreviews;

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-lg font-semibold mb-4">
          {aiSuggestedMoods && aiSuggestedMoods.length > 0 ? "AI-Suggested Mood Palettes" : "Pick Favorite Mood Palette"}
        </h3>
        {isGeneratingMoodSuggestions && (
          <div className="flex items-center gap-2 mb-4 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Analyzing your image to suggest moods...</span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          {moodsToDisplay.map((preset) => (
            <button
              key={preset.id}
              onClick={() => handlePresetClick(preset.id)}
              disabled={isApplying || isLoading}
              className={`group relative rounded-lg border-2 p-4 text-left transition-all hover:scale-[1.02] ${
                selectedPreset === preset.id
                  ? "border-primary ring-2 ring-primary ring-offset-2"
                  : "border-border hover:border-primary/50"
              } ${isApplying || isLoading ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              <div className="space-y-3">
                <h4 className="font-medium">{preset.label}</h4>
                <p className="text-sm text-muted-foreground">
                  {preset.description}
                </p>
                
                <div className="flex gap-2">
                  {preset.colors.map((color, i) => (
                    <div
                      key={i}
                      className="h-8 flex-1 rounded border border-border"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
              {selectedPreset === preset.id && (
                <div className="absolute top-2 right-2 w-6 h-6 bg-primary rounded-full flex items-center justify-center">
                  <svg
                    className="w-4 h-4 text-primary-foreground"
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                </div>
              )}
            </button>
          ))}
        </div>

        {selectedPreset && (
          <div className="flex justify-center mt-6">
            <Button
              onClick={handleApplyPreset}
              disabled={isApplying}
              size="lg"
            >
              {isApplying ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Applying Mood...
                </>
              ) : (
                "Use This Mood"
              )}
            </Button>
          </div>
        )}
      </div>

      <div className="border-t pt-8">
        <h3 className="text-lg font-semibold mb-4">
          Or Generate Custom Mood
        </h3>
        <div className="space-y-4">
          <div>
            <Label htmlFor="custom-mood">Describe your mood</Label>
            <Input
              id="custom-mood"
              placeholder="e.g., Sunset glow with warm purples and oranges"
              value={customDescription}
              onChange={(e) => setCustomDescription(e.target.value)}
              disabled={isApplying}
            />
          </div>

          <Button
            onClick={handleApplyCustom}
            disabled={!customDescription.trim() || isApplying}
            variant="outline"
            className="w-full"
          >
            {isApplying ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Applying Custom Mood...
              </>
            ) : (
              "Apply Custom Mood"
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};
