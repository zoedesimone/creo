import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Check, Loader2 } from "lucide-react";

export interface StyleOption {
  id: string;
  label: string;
  description: string;
}

const MEDIUM_OPTIONS: StyleOption[] = [
  { id: "pencil", label: "Pencil", description: "Museum-quality graphite with precise tonal gradations and micro-detail hatching" },
  { id: "ink", label: "Ink", description: "Professional editorial ink with confident linework and refined crosshatching" },
  { id: "watercolor", label: "Watercolor", description: "Gallery-quality transparent washes with luminous wet-on-wet transitions" },
  { id: "marker", label: "Marker", description: "High-end concept art rendering with saturated, layered tones and precise blending" },
  { id: "oil-paint", label: "Oil Paint", description: "Museum-quality impasto texture with rich chromatic depth and masterful brushwork" },
  { id: "digital-paint", label: "Digital Paint", description: "Polished AAA-grade digital illustration with silky gradients and precise edge control" },
  { id: "photoreal", label: "Photoreal", description: "Ultra-high-res 8K photorealistic rendering with natural micro-textures" },
  { id: "editorial-photo", label: "Editorial Photo", description: "High-fashion editorial photography with dramatic studio lighting and magazine-quality finish" },
];

interface StyleSelectorProps {
  selectedStyle: string | null;
  onApplyStyle: (styleId: string, styleLabel: string, styleDescription: string) => void;
  isApplying: boolean;
  preserveColors?: boolean;
  onPreserveColorsChange?: (value: boolean) => void;
}

export const StyleSelector = ({ selectedStyle, onApplyStyle, isApplying, preserveColors = true, onPreserveColorsChange }: StyleSelectorProps) => {
  const [hoveredStyle, setHoveredStyle] = useState<string | null>(null);
  const [customMedium, setCustomMedium] = useState("");

  const handleApplyCustom = () => {
    if (customMedium.trim()) {
      onApplyStyle("custom", customMedium.trim(), customMedium.trim());
    }
  };

  return (
    <div className="space-y-3">
      {onPreserveColorsChange && (
        <div className="pb-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="preserve-style-colors" className="text-xs font-medium">
              Preserve colors
            </Label>
            <Switch
              id="preserve-style-colors"
              checked={preserveColors}
              onCheckedChange={onPreserveColorsChange}
            />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Keeps the colors from the previous stage and only changes the medium.
          </p>
        </div>
      )}
      <h4 className="text-xs font-semibold text-muted-foreground uppercase">Medium</h4>
      <div className="space-y-1.5">
        {MEDIUM_OPTIONS.map((medium) => {
          const isSelected = selectedStyle === medium.id;
          const isHovered = hoveredStyle === medium.id;

          return (
            <button
              key={medium.id}
              disabled={isApplying}
              onMouseEnter={() => setHoveredStyle(medium.id)}
              onMouseLeave={() => setHoveredStyle(null)}
              onClick={() => onApplyStyle(medium.id, medium.label, medium.description)}
              className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all text-sm ${
                isSelected
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border hover:border-primary/30 hover:bg-primary/5 text-foreground"
              } ${isApplying ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium">{medium.label}</span>
                {isSelected && !isApplying && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                {isApplying && selectedStyle === medium.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />}
              </div>
              {(isHovered || isSelected) && (
                <p className={`text-xs mt-1 ${isHovered && !isSelected ? "text-foreground" : "text-muted-foreground"}`}>{medium.description}</p>
              )}
            </button>
          );
        })}
      </div>

      <Separator className="my-4" />

      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase">Custom Medium</h4>
        <Input
          placeholder="e.g. charcoal on textured paper"
          value={customMedium}
          onChange={(e) => setCustomMedium(e.target.value)}
          disabled={isApplying}
          className="text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && customMedium.trim() && !isApplying) {
              handleApplyCustom();
            }
          }}
        />
        <Button
          size="sm"
          className="w-full"
          disabled={!customMedium.trim() || isApplying}
          onClick={handleApplyCustom}
        >
          {isApplying && selectedStyle === "custom" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
          ) : null}
          Apply Medium
        </Button>
      </div>
    </div>
  );
};
