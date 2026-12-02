import { Button } from "@/components/ui/button";

export type AspectRatio = "square" | "widescreen" | "vertical";

interface AspectRatioSelectorProps {
  value: AspectRatio;
  onChange: (ratio: AspectRatio) => void;
  disabled?: boolean;
}

export const AspectRatioSelector = ({ value, onChange, disabled }: AspectRatioSelectorProps) => {
  const ratios: { id: AspectRatio; label: string; icon: string }[] = [
    { id: "square", label: "Square", icon: "▢" },
    { id: "widescreen", label: "Widescreen", icon: "▭" },
    { id: "vertical", label: "Vertical", icon: "▯" },
  ];

  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground">Aspect Ratio</span>
      <div className="flex gap-1 p-1 bg-muted rounded-lg">
        {ratios.map((ratio) => (
          <Button
            key={ratio.id}
            type="button"
            variant={value === ratio.id ? "default" : "ghost"}
            size="sm"
            onClick={() => onChange(ratio.id)}
            disabled={disabled}
            className="gap-2 h-8"
          >
            <span className="text-base">{ratio.icon}</span>
            <span className="text-xs">{ratio.label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
};
