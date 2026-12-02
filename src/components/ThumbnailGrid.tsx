import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

interface Thumbnail {
  id: string;
  url: string;
  viewpoint: string;
}

interface ThumbnailGridProps {
  thumbnails: Thumbnail[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onGenerateMore: () => void;
  isGenerating: boolean;
  aspectRatio: "square" | "widescreen" | "vertical";
}

export const ThumbnailGrid = ({ 
  thumbnails, 
  selectedId, 
  onSelect, 
  onGenerateMore, 
  isGenerating,
  aspectRatio 
}: ThumbnailGridProps) => {
  // Determine grid columns and aspect ratio class based on image aspect ratio
  const gridCols = aspectRatio === "widescreen" ? "grid-cols-2" : "grid-cols-3";
  const aspectClass = 
    aspectRatio === "square" ? "aspect-square" :
    aspectRatio === "widescreen" ? "aspect-[16/9]" :
    "aspect-[9/16]";
  if (thumbnails.length === 0 && !isGenerating) {
    return null;
  }

  return (
    <div className="h-full flex flex-col">
      <div className={`grid ${gridCols} gap-2 max-w-2xl mx-auto w-full`}>
        {thumbnails.map((thumbnail) => (
          <button
            key={thumbnail.id}
            onClick={() => onSelect(thumbnail.id)}
            className={`group relative w-full ${aspectClass} rounded-lg overflow-hidden transition-all hover:scale-[1.02] ${
              selectedId === thumbnail.id
                ? "ring-[3px] ring-primary shadow-md shadow-primary/20"
                : "ring-1 ring-border hover:ring-primary/50"
            }`}
          >
            <img
              src={thumbnail.url}
              alt={thumbnail.viewpoint}
              className="w-full h-full object-cover"
            />
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-2">
              <p className="text-white text-xs font-medium">{thumbnail.viewpoint}</p>
            </div>
            {selectedId === thumbnail.id && (
              <div className="absolute top-2 right-2 w-5 h-5 bg-primary rounded-full flex items-center justify-center">
                <svg className="w-3 h-3 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
              </div>
            )}
          </button>
        ))}
        
        {isGenerating && (
          <>
            {[...Array(6 - thumbnails.length)].map((_, i) => (
              <div
                key={`loading-${i}`}
                className={`w-full rounded-lg border-2 border-dashed border-border bg-muted flex items-center justify-center ${aspectClass}`}
              >
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ))}
          </>
        )}
      </div>

      {thumbnails.length > 0 && !isGenerating && (
        <div className="flex justify-center pt-2">
          <Button
            onClick={onGenerateMore}
            variant="outline"
            disabled={isGenerating}
            size="sm"
          >
            Generate More Layouts
          </Button>
        </div>
      )}
    </div>
  );
};
