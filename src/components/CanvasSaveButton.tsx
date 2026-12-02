import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface CanvasSaveButtonProps {
  onClick: () => void;
  disabled?: boolean;
}

export const CanvasSaveButton = ({ onClick, disabled }: CanvasSaveButtonProps) => {
  return (
    <div className="absolute bottom-4 right-4 z-10">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="secondary"
            size="icon"
            className="w-9 h-9 shadow-md"
            onClick={onClick}
            disabled={disabled}
          >
            <Save className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-[200px]">
          <p className="font-semibold text-xs">Save Snapshot</p>
          <p className="text-xs text-muted-foreground font-normal">Save current state to the timeline</p>
        </TooltipContent>
      </Tooltip>
    </div>
  );
};
