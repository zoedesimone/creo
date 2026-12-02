import { useState } from "react";
import { Palette, Lightbulb, Brush, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";

export type RightPanelTab = "color" | "lighting" | "style" | "refine" | null;

interface RightPanelProps {
  activeTab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  colorContent?: React.ReactNode;
  lightingContent?: React.ReactNode;
  styleContent?: React.ReactNode;
  refineContent?: React.ReactNode;
}

const tabLabels: Record<string, string> = {
  refine: "Sketch",
  color: "Color",
  lighting: "Lighting",
  style: "Finish Medium",
};

const mainTabs = [
  { id: "refine" as const, label: "Sketch", icon: Wand2, description: "AI-assisted sketch refinement and upscaling" },
  { id: "color" as const, label: "Color", icon: Palette, description: "Paint and apply color palettes" },
  { id: "lighting" as const, label: "Lighting", icon: Lightbulb, description: "Position lights, set time of day" },
  { id: "style" as const, label: "Finish Medium", icon: Brush, description: "Choose the rendering medium for your image" },
];

export const RightPanel = ({
  activeTab,
  onTabChange,
  colorContent,
  lightingContent,
  styleContent,
  refineContent,
}: RightPanelProps) => {
  const isOpen = activeTab !== null;

  return (
    <div className="flex h-full shrink-0">
      {/* Pop-out panel */}
      {isOpen && (
        <div className="w-72 bg-card border-l border-border flex flex-col animate-in slide-in-from-right-5 duration-200">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border">
            <h3 className="text-sm font-semibold">{activeTab ? tabLabels[activeTab] || activeTab : ""}</h3>
            <Button
              variant="ghost"
              size="icon"
              className="w-7 h-7"
              onClick={() => onTabChange(null)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-3">
              {activeTab === "refine" && refineContent}
              {activeTab === "color" && colorContent}
              {activeTab === "lighting" && lightingContent}
              {activeTab === "style" && styleContent}
            </div>
          </ScrollArea>
        </div>
      )}

      {/* Tab icons strip */}
      <div data-walkthrough="right-panel" className="w-12 bg-card border-l border-border flex flex-col items-center py-3 gap-1 shrink-0">
        {mainTabs.map(({ id, label, icon: Icon, description }) => (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <Button
                data-walkthrough={`right-panel-${id}`}
                variant={activeTab === id ? "default" : "ghost"}
                size="icon"
                className="w-9 h-9"
                onClick={() => onTabChange(activeTab === id ? null : id)}
              >
                <Icon className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left" className="max-w-[200px]">
              <p className="font-semibold text-xs">{label}</p>
              <p className="text-xs text-muted-foreground font-normal">{description}</p>
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
};
