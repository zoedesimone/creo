import { useState, useEffect } from "react";
import { Brain, ChevronDown, ChevronUp, X } from "lucide-react";

interface ReasoningBadgeProps {
  reasoning: string;
  autoDismissMs?: number;
}

export const ReasoningBadge = ({ reasoning, autoDismissMs = 10000 }: ReasoningBadgeProps) => {
  const [visible, setVisible] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), autoDismissMs);
    return () => clearTimeout(timer);
  }, [autoDismissMs]);

  if (!visible || !reasoning) return null;

  return (
    <div className="absolute top-3 left-3 z-20 max-w-xs animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="bg-card/95 backdrop-blur border border-border rounded-lg shadow-lg">
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 px-3 py-2 w-full text-left"
        >
          <Brain className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-xs font-medium text-foreground truncate">AI Reasoning</span>
          {expanded ? (
            <ChevronUp className="w-3 h-3 text-muted-foreground ml-auto shrink-0" />
          ) : (
            <ChevronDown className="w-3 h-3 text-muted-foreground ml-auto shrink-0" />
          )}
          <button
            onClick={(e) => { e.stopPropagation(); setVisible(false); }}
            className="ml-1 shrink-0"
          >
            <X className="w-3 h-3 text-muted-foreground hover:text-foreground" />
          </button>
        </button>
        {expanded && (
          <div className="px-3 pb-3 border-t border-border pt-2">
            <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">{reasoning}</p>
          </div>
        )}
      </div>
    </div>
  );
};
