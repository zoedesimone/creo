import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Plus, Image as ImageIcon, PaintBucket } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

type RegionMode = "whole" | "mask";

interface RefinementBarProps {
  onRefine: (prompt: string) => void;
  onApplyVariation: (imageUrl: string) => void;
  isRefining: boolean;
  hasMask: boolean;
  imageUrl: string;
  maskUrl: string;
  originalPrompt: string;
  onVariationsChange?: (variations: Variation[]) => void;
  onLoadingChange?: (isLoading: boolean) => void;
  onRegionModeChange?: (mode: RegionMode) => void;
}
interface SuggestionCategory {
  name: string;
  suggestions: string[];
}
interface Variation {
  imageUrl: string;
  prompt: string;
  description: string;
}
export type { Variation, RegionMode };
interface VariationGridProps {
  variations: Variation[];
  onSelect: (imageUrl: string) => void;
  isLoading: boolean;
}
const VariationGrid = ({
  variations,
  onSelect,
  isLoading
}: VariationGridProps) => {
  if (isLoading) {
    return <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>;
  }
  if (variations.length === 0) return null;
  return <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Select a variation to apply:</p>
      <div className="grid grid-cols-2 gap-4">
        {variations.map((variation, index) => <div key={index} className="space-y-2 border rounded-lg p-3 hover:border-primary transition-colors cursor-pointer" onClick={() => onSelect(variation.imageUrl)}>
            <img src={variation.imageUrl} alt={variation.description} className="w-full aspect-square object-cover rounded" />
            <p className="text-xs font-medium">{variation.description}</p>
            <p className="text-xs text-muted-foreground line-clamp-2">{variation.prompt}</p>
          </div>)}
      </div>
    </div>;
};
export const RefinementBar = ({
  onRefine,
  onApplyVariation,
  isRefining,
  hasMask,
  imageUrl,
  maskUrl,
  originalPrompt,
  onVariationsChange,
  onLoadingChange,
  onRegionModeChange
}: RefinementBarProps) => {
  const [customPrompt, setCustomPrompt] = useState("");
  const [suggestions, setSuggestions] = useState<SuggestionCategory[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [variations, setVariations] = useState<Variation[]>([]);
  const [regionMode, setRegionMode] = useState<RegionMode>("mask");
  // DISABLED: const [isGeneratingVariations, setIsGeneratingVariations] = useState(false);
  
  
  // Track previous maskUrl to detect actual changes
  const prevMaskUrlRef = useRef<string>('');

  // Clear suggestions and variations when mask changes
  useEffect(() => {
    if (maskUrl && maskUrl !== prevMaskUrlRef.current) {
      setSuggestions([]);
      setVariations([]);
      if (onVariationsChange) {
        onVariationsChange([]);
      }
      prevMaskUrlRef.current = maskUrl;
    }
  }, [maskUrl, onVariationsChange]);

  // Auto-fetch suggestions only when a mask is present, debounced to avoid firing mid-paint
  useEffect(() => {
    if (!imageUrl || !hasMask || !maskUrl) return;
    const timer = setTimeout(() => {
      fetchSuggestions();
    }, 1500);
    return () => clearTimeout(timer);
  }, [hasMask, imageUrl, maskUrl]);
  const createCompositeImage = (imgUrl: string, mask: string): Promise<string> => {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject("No canvas context");

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        ctx.drawImage(img, 0, 0, 1024, 1024);

        const maskImg = new Image();
        maskImg.onload = () => {
          // Draw mask onto temp canvas to read pixels
          const tempCanvas = document.createElement("canvas");
          tempCanvas.width = 1024;
          tempCanvas.height = 1024;
          const tempCtx = tempCanvas.getContext("2d")!;
          tempCtx.drawImage(maskImg, 0, 0, 1024, 1024);
          const maskData = tempCtx.getImageData(0, 0, 1024, 1024);

          // Paint blue overlay where mask is transparent (edited area)
          // Mask format: black = keep, transparent/white = edit area
          ctx.fillStyle = "rgba(0, 98, 255, 0.5)";
          for (let y = 0; y < 1024; y++) {
            for (let x = 0; x < 1024; x++) {
              const idx = (y * 1024 + x) * 4;
              const r = maskData.data[idx];
              const g = maskData.data[idx + 1];
              const b = maskData.data[idx + 2];
              // If not black (i.e. the editable area), paint blue
              if (r > 10 || g > 10 || b > 10) {
                ctx.fillRect(x, y, 1, 1);
              }
            }
          }

          resolve(canvas.toDataURL("image/png"));
        };
        maskImg.src = mask;
      };
      img.onerror = () => reject("Failed to load image");
      img.src = imgUrl;
    });
  };

  const fetchSuggestions = async () => {
    if (!imageUrl) return;
    setIsLoadingSuggestions(true);
    try {
      const absoluteImageUrl = imageUrl.startsWith('http') || imageUrl.startsWith('data:') ? imageUrl : `${window.location.origin}${imageUrl}`;
      let compositeUrl: string | null = null;
      if (hasMask && maskUrl) {
        compositeUrl = await createCompositeImage(imageUrl, maskUrl);
      }
      const {
        data,
        error
      } = await supabase.functions.invoke("suggest-refinements", {
        body: {
          imageUrl: absoluteImageUrl,
          maskUrl: compositeUrl,
          originalPrompt,
          hasMask: hasMask && !!maskUrl
        }
      });
      if (error) throw error;
      setSuggestions(data.categories || []);
    } catch (error: any) {
      toast.error("Failed to fetch refinement suggestions");
    } finally {
      setIsLoadingSuggestions(false);
    }
  };
  // DISABLED: Variation generation - can be re-enabled in the future
  // const generateVariations = async (prompt: string) => {
  //   if (!imageUrl || !maskUrl) return;
  //   setIsGeneratingVariations(true);
  //   if (onLoadingChange) onLoadingChange(true);
  //   setVariations([]);
  //   try {
  //     const {
  //       data,
  //       error
  //     } = await supabase.functions.invoke("generate-variations", {
  //       body: {
  //         imageUrl,
  //         maskUrl,
  //         basePrompt: prompt
  //       }
  //     });
  //     if (error) throw error;
  //     const newVariations = data.variations || [];
  //     setVariations(newVariations);
  //     if (onVariationsChange) {
  //       onVariationsChange(newVariations);
  //     }
  //   } catch (error: any) {
  //     toast.error("Failed to generate variations");
  //   } finally {
  //     setIsGeneratingVariations(false);
  //     if (onLoadingChange) onLoadingChange(false);
  //   }
  // };
  const handleSuggestionClick = (suggestion: string) => {
    // Directly apply the edit instead of generating variations
    onRefine(suggestion);
  };
  const handleApplyVariation = (imageUrl: string) => {
    onApplyVariation(imageUrl);
    setVariations([]);
    setSuggestions([]);
    if (onVariationsChange) {
      onVariationsChange([]);
    }
  };
  const handleCustomSubmit = () => {
    if (customPrompt.trim()) {
      // Directly apply the edit instead of generating variations
      onRefine(customPrompt);
      setCustomPrompt(""); // Clear the input after submitting
    }
  };
  return <div className="space-y-6">
      <h2 className="text-lg font-semibold">What do you want to change?</h2>

      {/* Region mode selector */}
      <div className="flex gap-2">
        <button
          onClick={() => { setRegionMode("whole"); onRegionModeChange?.("whole"); }}
          className={`flex-1 flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
            regionMode === "whole"
              ? "border-primary bg-primary/10 text-foreground"
              : "border-border bg-background text-muted-foreground hover:bg-accent"
          }`}
        >
          <ImageIcon className="h-4 w-4 shrink-0" />
          Whole image
        </button>
        <button
          onClick={() => { setRegionMode("mask"); onRegionModeChange?.("mask"); }}
          className={`flex-1 flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
            regionMode === "mask"
              ? "border-primary bg-primary/10 text-foreground"
              : "border-border bg-background text-muted-foreground hover:bg-accent"
          }`}
        >
          <PaintBucket className="h-4 w-4 shrink-0" />
          Mask a region
        </button>
      </div>

      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {regionMode === "mask"
            ? "Paint over the area you want to change, then describe the edit below."
            : "Describe the change you'd like to apply to the entire image."}
        </p>
        <div className="flex gap-2">
          <Input value={customPrompt} onChange={e => setCustomPrompt(e.target.value)} placeholder="Describe what you want to change..." disabled={isRefining} onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleCustomSubmit();
          }
        }} />
          <Button onClick={handleCustomSubmit} disabled={!customPrompt.trim() || isRefining}>
            {isRefining ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
          </Button>
        </div>
      </div>

      {isLoadingSuggestions ? <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div> : suggestions.length > 0 ? <div className="space-y-3">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Recommendations</h3>
          <Accordion type="single" collapsible className="w-full">
            {suggestions.map((category, idx) => <AccordionItem key={idx} value={`item-${idx}`}>
                <AccordionTrigger className="text-sm font-medium">
                  {category.name}
                </AccordionTrigger>
                <AccordionContent>
                  <div className="flex flex-col gap-2 pt-2">
                    {category.suggestions.map((suggestion, sIdx) => <Button key={sIdx} variant="outline" size="sm" onClick={() => handleSuggestionClick(suggestion)} disabled={isRefining} className="gap-2 h-auto whitespace-normal text-left justify-start">
                        <Plus className="h-4 w-4 shrink-0" />
                        {suggestion}
                      </Button>)}
                  </div>
                </AccordionContent>
              </AccordionItem>)}
          </Accordion>
        </div> : null}
    </div>;
};

// Export VariationGrid for external use
export { VariationGrid };