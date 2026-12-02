import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { PromptBar } from "@/components/PromptBar";
import { ThumbnailGrid } from "@/components/ThumbnailGrid";
import { AspectRatioSelector, type AspectRatio } from "@/components/AspectRatioSelector";
import { ExampleGallery } from "@/components/ExampleGallery";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Upload } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

export type LayoutMode = "viewpoints" | "variations";

interface Thumbnail {
  id: string;
  url: string;
  viewpoint: string;
}

interface StartPageProps {
  thumbnails: Thumbnail[];
  selectedThumbnail: string | null;
  onGenerate: (prompt: string) => void;
  onSelectThumbnail: (id: string) => void;
  onGenerateMore: () => void;
  isGenerating: boolean;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onSelectExample: (workflowId: string) => void;
  initialPrompt?: string;
  onUploadImage?: (file: File) => void;
  isDecomposing?: boolean;
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
}

export const StartPage = ({
  thumbnails,
  selectedThumbnail,
  onGenerate,
  onSelectThumbnail,
  onGenerateMore,
  isGenerating,
  aspectRatio,
  onAspectRatioChange,
  onSelectExample,
  initialPrompt,
  onUploadImage,
  isDecomposing,
  layoutMode,
  onLayoutModeChange,
}: StartPageProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const busy = isGenerating || !!isDecomposing;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUploadImage) {
      onUploadImage(file);
    }
    e.target.value = "";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => setIsDragging(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && onUploadImage) {
      onUploadImage(file);
    }
  };

  return (
    <div className="h-screen bg-background flex flex-col">
      {/* Top bar with branding */}
      <div className="px-6 py-4 shrink-0">
        <span className="text-2xl font-bold tracking-wide text-foreground lowercase">
          creo
        </span>
      </div>

      {/* Centered content */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 -mt-16">

        {/* Heading */}
        <div className="space-y-2 text-center mb-8">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Create something new
          </h1>
          <p className="text-muted-foreground text-base">
            Start from a prompt or an existing image
          </p>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="idea" className="w-full max-w-2xl">
          <TabsList className="grid w-full grid-cols-2 mb-6">
            <TabsTrigger value="idea" disabled={busy}>Start from idea</TabsTrigger>
            <TabsTrigger value="image" disabled={busy}>Start from image</TabsTrigger>
          </TabsList>

          {/* Shared box – both panels overlap in the same space */}
          <div className="relative min-h-[88px]">
            <TabsContent value="idea" forceMount className="data-[state=inactive]:hidden space-y-3 flex flex-col justify-center">
              <PromptBar onGenerate={onGenerate} isGenerating={busy} initialValue={initialPrompt} />
              {/* Layout mode selector hidden – defaults to "variations" */}
            </TabsContent>

            <TabsContent value="image" forceMount className="data-[state=inactive]:hidden h-full absolute inset-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                disabled={busy}
              className={`w-full h-full rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 text-center transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50"
              }`}
              >
              <Upload className="w-5 h-5 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                {isDecomposing ? "Decomposing image…" : "Drop an image here or click to browse"}
              </p>
              <p className="text-xs text-muted-foreground">
                We'll reverse-engineer it into editable stages
              </p>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
            </TabsContent>
          </div>
        </Tabs>

        {/* Example gallery - always visible when idle */}
        {thumbnails.length === 0 && !isGenerating && !isDecomposing && (
          <div className="w-full max-w-4xl mt-12">
            <ExampleGallery onSelectExample={onSelectExample} disabled={isGenerating} />
          </div>
        )}

        {/* Decomposition progress */}
        {isDecomposing && (
          <div className="w-full max-w-md mt-8 text-center space-y-3">
            <div className="flex items-center justify-center gap-2">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span className="text-sm text-muted-foreground">Processing stages with AI…</span>
            </div>
            <p className="text-xs text-muted-foreground">This may take a minute</p>
          </div>
        )}

        {/* Thumbnail grid */}
        {(thumbnails.length > 0 || isGenerating) && !isDecomposing && (
          <div className="w-full max-w-4xl mt-8">
            <ThumbnailGrid
              thumbnails={thumbnails}
              selectedId={selectedThumbnail}
              onSelect={onSelectThumbnail}
              onGenerateMore={onGenerateMore}
              isGenerating={isGenerating}
              aspectRatio={aspectRatio}
            />
          </div>
        )}
      </div>
    </div>
  );
};
