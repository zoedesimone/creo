import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { LoadingSpinner } from "@/components/LoadingSpinner";

interface Variation {
  imageUrl: string;
  prompt: string;
  description: string;
}

interface VariationCarouselProps {
  variations: Variation[];
  onSelect: (imageUrl: string) => void;
  isLoading: boolean;
  basePrompt: string;
}

export const VariationCarousel = ({ variations, onSelect, isLoading, basePrompt }: VariationCarouselProps) => {
  if (isLoading) {
    return (
      <Card className="p-6">
        <div className="space-y-4">
          <h3 className="font-semibold text-foreground">Generating variations...</h3>
          <div className="flex flex-col items-center justify-center py-8">
            <LoadingSpinner />
            <p className="text-sm text-muted-foreground mt-4">Creating 4 unique options</p>
          </div>
        </div>
      </Card>
    );
  }

  if (variations.length === 0) {
    return null;
  }

  return (
    <Card className="p-6">
      <div className="space-y-4">
        <div>
          <h3 className="font-semibold text-foreground">Exploring: "{basePrompt}"</h3>
          <p className="text-sm text-muted-foreground">Choose a variation to apply</p>
        </div>

        <Carousel className="w-full">
          <CarouselContent>
            {variations.map((variation, index) => (
              <CarouselItem key={index}>
                <Card className="p-4 space-y-3">
                  <div className="aspect-square rounded-lg overflow-hidden bg-muted">
                    <img
                      src={variation.imageUrl}
                      alt={variation.description}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-foreground line-clamp-2">
                      {variation.description}
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {variation.prompt}
                    </p>
                  </div>

                  <Button
                    onClick={() => onSelect(variation.imageUrl)}
                    className="w-full"
                  >
                    Apply This Variation
                  </Button>
                </Card>
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>

        <p className="text-xs text-muted-foreground text-center">
          {variations.length} variations generated • Swipe to explore
        </p>
      </div>
    </Card>
  );
};
