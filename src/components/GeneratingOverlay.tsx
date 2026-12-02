interface GeneratingOverlayProps {
  show: boolean;
  label?: string;
}

export const GeneratingOverlay = ({ show, label = "Generating..." }: GeneratingOverlayProps) => {
  if (!show) return null;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none animate-blur-reveal rounded-xl overflow-hidden">
      <div className="px-4 py-2 rounded-full bg-background/80 backdrop-blur-sm shadow-lg">
        <span className="text-sm font-medium text-muted-foreground animate-pulse">{label}</span>
      </div>
    </div>
  );
};
