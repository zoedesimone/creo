import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { type WorkflowStage } from "./StageNavigator";

interface WalkthroughStep {
  target: string;
  title: string;
  body: string;
  stage?: WorkflowStage;
  position?: "top" | "bottom" | "left" | "right";
}

const STEPS: WalkthroughStep[] = [
  {
    target: "toolbar",
    title: "Drawing Tools",
    body: "Your direct manipulation toolkit: Sketch to draw, Erase to remove, Lasso to select regions, Mask & Prompt for targeted AI edits, and Clean Up for quick fixes.",
    stage: "refinement",
    position: "right",
  },
  {
    target: "right-panel",
    title: "AI Stages",
    body: "These four tabs drive your creative pipeline — Sketch, Color, Lighting, and Finish Medium. Each one adds a new layer to your image.",
    stage: "refinement",
    position: "left",
  },
  {
    target: "right-panel-color",
    title: "Color",
    body: "Paint colors directly onto your sketch with a watercolor brush, then let AI autocomplete the palette across the full image.",
    stage: "color",
    position: "left",
  },
  {
    target: "right-panel-lighting",
    title: "Lighting",
    body: "Add light sources, set their direction and intensity, and apply dramatic effects like chiaroscuro or golden hour.",
    stage: "lighting",
    position: "left",
  },
  {
    target: "right-panel-style",
    title: "Finish Medium",
    body: "Elevate your image with a high-resolution artistic finish — from museum-quality graphite to editorial photography. This step takes everything to the next level.",
    stage: "mood",
    position: "left",
  },
  {
    target: "layer-panel",
    title: "Layer Stack",
    body: "Every stage you apply creates a layer here. Toggle visibility, preview the latest result, and click any layer to go back and edit it. Changes automatically re-apply all layers above.",
    stage: "mood",
    position: "right",
  },
  {
    target: "layer-panel",
    title: "Non-Destructive Editing",
    body: "Go back to any earlier layer — for example, change your color palette — and all downstream layers (Lighting, Finish) are automatically re-applied to your new version. Fully non-destructive.",
    stage: "color",
    position: "right",
  },
];

interface HistoryItemLike {
  url: string;
  stage: WorkflowStage;
}

interface WalkthroughOverlayProps {
  isActive: boolean;
  onDismiss: () => void;
  onStageChange: (stage: WorkflowStage) => void;
  onImageChange?: (url: string) => void;
  history?: HistoryItemLike[];
}

export const WalkthroughOverlay = ({
  isActive,
  onDismiss,
  onStageChange,
  onImageChange,
  history = [],
}: WalkthroughOverlayProps) => {
  const [step, setStep] = useState(0);
  const [bubbleStyle, setBubbleStyle] = useState<React.CSSProperties>({});
  const [caretStyle, setCaretStyle] = useState<React.CSSProperties>({});
  const [caretClass, setCaretClass] = useState("");
  const [spotlightRect, setSpotlightRect] = useState<DOMRect | null>(null);
  const rafRef = useRef<number>();

  const currentStep = STEPS[step];

  const positionBubble = useCallback(() => {
    if (!isActive || !currentStep) return;
    const el = document.querySelector(`[data-walkthrough="${currentStep.target}"]`);
    if (!el) {
      setBubbleStyle({ top: "50%", left: "50%", transform: "translate(-50%, -50%)" });
      setSpotlightRect(null);
      setCaretClass("");
      return;
    }

    const rect = el.getBoundingClientRect();
    setSpotlightRect(rect);
    const pad = 12;
    const pos = currentStep.position || "top";

    const bubbleWidth = 320; // max-w-xs = 20rem = 320px
    const halfBubble = bubbleWidth / 2;
    const minLeft = halfBubble + 8;
    const maxLeft = window.innerWidth - halfBubble - 8;

    if (pos === "top") {
      const rawLeft = rect.left + rect.width / 2;
      const clampedLeft = Math.max(minLeft, Math.min(maxLeft, rawLeft));
      const caretOffset = rawLeft - clampedLeft;
      setBubbleStyle({
        bottom: `${window.innerHeight - rect.top + pad}px`,
        left: `${clampedLeft}px`,
        transform: "translateX(-50%)",
      });
      setCaretStyle({ left: `calc(50% + ${caretOffset}px)`, transform: "translateX(-50%)" });
      setCaretClass("caret-bottom");
    } else if (pos === "bottom") {
      const rawLeft = rect.left + rect.width / 2;
      const clampedLeft = Math.max(minLeft, Math.min(maxLeft, rawLeft));
      const caretOffset = rawLeft - clampedLeft;
      setBubbleStyle({
        top: `${rect.bottom + pad}px`,
        left: `${clampedLeft}px`,
        transform: "translateX(-50%)",
      });
      setCaretStyle({ left: `calc(50% + ${caretOffset}px)`, transform: "translateX(-50%)" });
      setCaretClass("caret-top");
    } else if (pos === "right") {
      setBubbleStyle({
        top: `${rect.top + rect.height / 2}px`,
        left: `${rect.right + pad}px`,
        transform: "translateY(-50%)",
      });
      setCaretStyle({ top: "50%", transform: "translateY(-50%)" });
      setCaretClass("caret-left");
    } else if (pos === "left") {
      setBubbleStyle({
        top: `${rect.top + rect.height / 2}px`,
        right: `${window.innerWidth - rect.left + pad}px`,
        transform: "translateY(-50%)",
      });
      setCaretStyle({ top: "50%", transform: "translateY(-50%)" });
      setCaretClass("caret-right");
    }
  }, [isActive, currentStep]);

  // Switch stage AND image when step changes
  useEffect(() => {
    if (!isActive || !currentStep?.stage) return;
    onStageChange(currentStep.stage);

    // Find a relevant image from history for this stage
    if (onImageChange && history.length > 0) {
      const stageItems = history.filter(h => h.stage === currentStep.stage);
      if (stageItems.length > 0) {
        // Pick the last item for this stage (most refined version)
        onImageChange(stageItems[stageItems.length - 1].url);
      }
    }
  }, [step, isActive]);

  // Position after a short delay to let stage switch render
  useEffect(() => {
    if (!isActive) return;
    const timer = setTimeout(positionBubble, 150);
    return () => clearTimeout(timer);
  }, [step, isActive, positionBubble]);

  // Reposition on resize
  useEffect(() => {
    if (!isActive) return;
    window.addEventListener("resize", positionBubble);
    return () => window.removeEventListener("resize", positionBubble);
  }, [isActive, positionBubble]);

  // Reset step on activation
  useEffect(() => {
    if (isActive) setStep(0);
  }, [isActive]);

  if (!isActive || !currentStep) return null;

  const handleNext = () => {
    if (step < STEPS.length - 1) setStep(step + 1);
    else onDismiss();
  };
  const handleBack = () => {
    if (step > 0) setStep(step - 1);
  };

  // Spotlight clip-path
  const overlayStyle: React.CSSProperties = spotlightRect
    ? {
        clipPath: `polygon(
          0% 0%, 0% 100%, 
          ${spotlightRect.left - 4}px 100%, 
          ${spotlightRect.left - 4}px ${spotlightRect.top - 4}px, 
          ${spotlightRect.right + 4}px ${spotlightRect.top - 4}px, 
          ${spotlightRect.right + 4}px ${spotlightRect.bottom + 4}px, 
          ${spotlightRect.left - 4}px ${spotlightRect.bottom + 4}px, 
          ${spotlightRect.left - 4}px 100%, 
          100% 100%, 100% 0%
        )`,
      }
    : {};

  return (
    <div className="fixed inset-0 z-[100]">
      {/* Backdrop with spotlight cutout */}
      <div
        className="absolute inset-0 bg-black/50 transition-all duration-300"
        style={overlayStyle}
        onClick={onDismiss}
      />

      {/* Spotlight ring */}
      {spotlightRect && (
        <div
          className="absolute rounded-lg ring-2 ring-primary/60 pointer-events-none transition-all duration-300"
          style={{
            top: spotlightRect.top - 4,
            left: spotlightRect.left - 4,
            width: spotlightRect.width + 8,
            height: spotlightRect.height + 8,
          }}
        />
      )}

      {/* Bubble */}
      <div
        className="absolute z-[101] bg-card border border-border rounded-xl shadow-2xl p-4 max-w-xs animate-in fade-in-0 zoom-in-95 duration-200"
        style={bubbleStyle}
      >
        {/* Caret */}
        <div className={`walkthrough-caret ${caretClass}`} style={caretStyle} />

        {/* Close */}
        <button
          onClick={onDismiss}
          className="absolute top-2 right-2 text-muted-foreground hover:text-foreground"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        {/* Content */}
        <div className="pr-4">
          <p className="text-[10px] text-muted-foreground font-medium mb-1">
            {step + 1} of {STEPS.length}
          </p>
          <h3 className="text-sm font-semibold text-foreground mb-1">{currentStep.title}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{currentStep.body}</p>
        </div>

        {/* Navigation */}
        <div className="flex items-center justify-between mt-3 pt-2 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={onDismiss}
          >
            Skip
          </Button>
          <div className="flex gap-1">
            {step > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-3 text-xs"
                onClick={handleBack}
              >
                Back
              </Button>
            )}
            <Button size="sm" className="h-7 px-3 text-xs" onClick={handleNext}>
              {step === STEPS.length - 1 ? "Done" : "Next"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
