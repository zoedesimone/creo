import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Sparkles } from "lucide-react";

interface AIColorPalette {
  id: string;
  label: string;
  description: string;
  colors: string[];
}

interface AIColorPaletteSelectorProps {
  aiSuggestedPalettes: AIColorPalette[];
  isGenerating: boolean;
  selectedPalette: string | null;
  onSelectPalette: (paletteId: string) => void;
  onApplyPalette: (colors: string[]) => void;
  onGenerateFromVibe?: (vibe: string) => void;
  vibeGenerating?: boolean;
}

const defaultPalettes: AIColorPalette[] = [
  {
    id: "warm-sunset",
    label: "Warm Sunset",
    description: "Golden hour warmth with rich oranges and purples",
    colors: ["#FF6B35", "#F7931E", "#FDC830", "#8B5CF6"],
  },
  {
    id: "cool-ocean",
    label: "Cool Ocean",
    description: "Tranquil blues and teals with seafoam accents",
    colors: ["#0EA5E9", "#06B6D4", "#14B8A6", "#A5F3FC"],
  },
  {
    id: "nature-earth",
    label: "Nature Earth",
    description: "Organic greens and browns from natural landscapes",
    colors: ["#84CC16", "#22C55E", "#78350F", "#44403C"],
  },
  {
    id: "vibrant-pop",
    label: "Vibrant Pop",
    description: "Bold and energetic primary colors",
    colors: ["#EF4444", "#3B82F6", "#FACC15", "#EC4899"],
  },
];

export const AIColorPaletteSelector = ({
  aiSuggestedPalettes,
  isGenerating,
  selectedPalette,
  onSelectPalette,
  onApplyPalette,
  onGenerateFromVibe,
  vibeGenerating = false,
}: AIColorPaletteSelectorProps) => {
  const [vibeText, setVibeText] = useState("");
  const palettesToDisplay = aiSuggestedPalettes.length > 0 ? aiSuggestedPalettes : defaultPalettes;
  const selectedPaletteObj = palettesToDisplay.find(p => p.id === selectedPalette);

  const handleGenerate = () => {
    if (vibeText.trim() && onGenerateFromVibe) {
      onGenerateFromVibe(vibeText.trim());
    }
  };

  return (
    <div className="space-y-3">
      {/* Describe your color */}
      <div>
        <h4 className="text-xs font-semibold mb-2 text-muted-foreground uppercase">Describe Your Color</h4>
        <div className="flex gap-2">
          <Input
            placeholder="e.g. moody cyberpunk neon"
            value={vibeText}
            onChange={(e) => setVibeText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleGenerate()}
            disabled={vibeGenerating}
            className="h-8 text-xs"
          />
          <Button
            onClick={handleGenerate}
            disabled={!vibeText.trim() || vibeGenerating}
            size="sm"
            variant="secondary"
            className="shrink-0"
          >
            {vibeGenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          </Button>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold mb-3 text-muted-foreground uppercase">AI Suggested Palettes</h4>
        {isGenerating && (
          <div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Analyzing your image to suggest palettes...</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {palettesToDisplay.map((palette) => (
          <button
            key={palette.id}
            onClick={() => {
              onSelectPalette(palette.id);
              onApplyPalette(palette.colors);
            }}
            disabled={isGenerating}
            className={`group relative rounded border p-2 text-left transition-all hover:scale-[1.01] ${
              selectedPalette === palette.id
                ? "border-primary ring-1 ring-primary"
                : "border-border hover:border-primary/50"
            } ${isGenerating ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            <div className="space-y-1.5">
              <h4 className="font-medium text-xs truncate">{palette.label}</h4>
              <div className="flex gap-1">
                {palette.colors.map((color, idx) => (
                  <div
                    key={idx}
                    className="w-4 h-4 rounded-sm border border-border/50"
                    style={{ backgroundColor: color }}
                    title={color}
                  />
                ))}
              </div>
            </div>
          </button>
        ))}
      </div>

    </div>
  );
};
