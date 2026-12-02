import { useState } from "react";
import { Button } from "./ui/button";
import { HexColorPicker, HexColorInput } from "react-colorful";
import { Plus, X } from "lucide-react";

interface ColorPaletteSelectorProps {
  selectedPalette: string[];
  onPaletteChange: (palette: string[]) => void;
  selectedColor: string;
  onColorChange: (color: string) => void;
}

export const ColorPaletteSelector = ({
  selectedPalette,
  onPaletteChange,
  selectedColor,
  onColorChange,
}: ColorPaletteSelectorProps) => {
  const addColorToPalette = () => {
    if (selectedPalette.length >= 6) return;
    if (!selectedPalette.includes(selectedColor)) {
      onPaletteChange([...selectedPalette, selectedColor]);
    }
  };

  const removeColorFromPalette = (color: string) => {
    const newPalette = selectedPalette.filter(c => c !== color);
    onPaletteChange(newPalette);
  };

  return (
    <div className="flex flex-col gap-3">

      <div className="flex flex-col gap-2 w-[160px]">
        <HexColorPicker color={selectedColor} onChange={onColorChange} className="w-full !h-[120px]" />
        <div className="flex items-center gap-1.5 w-full">
          <HexColorInput
            color={selectedColor}
            onChange={onColorChange}
            className="flex-1 px-2 py-1 rounded-md border border-input bg-background text-xs"
            prefixed
          />
          <Button
            onClick={addColorToPalette}
            size="sm"
            variant="outline"
            className="h-7 w-7 p-0"
            disabled={selectedPalette.length >= 6 || selectedPalette.includes(selectedColor)}
            title="Save to palette"
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {/* Saved palette */}
      {selectedPalette.length > 0 && (
        <div>
          <div className="grid grid-cols-6 gap-1.5">
            {selectedPalette.map((color) => (
              <div key={color} className="relative group">
                <button
                  onClick={() => onColorChange(color)}
                  className={`h-8 w-8 rounded-md border-2 transition-all ${
                    selectedColor === color ? "border-primary scale-110" : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: color }}
                />
                <button
                  onClick={() => removeColorFromPalette(color)}
                  className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
