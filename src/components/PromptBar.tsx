import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowUp } from "lucide-react";

interface PromptBarProps {
  onGenerate: (prompt: string) => void;
  isGenerating: boolean;
  initialValue?: string;
}

export const PromptBar = ({ onGenerate, isGenerating, initialValue = "" }: PromptBarProps) => {
  const [prompt, setPrompt] = useState(initialValue);
  useEffect(() => { if (initialValue) setPrompt(initialValue); }, [initialValue]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim() && !isGenerating) {
      onGenerate(prompt);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full">
      <div className="relative">
        <Input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="a room with 2 students"
          className="w-full bg-card border-2 border-primary rounded-full px-4 py-2 pr-12 text-sm focus-visible:ring-0 focus-visible:ring-offset-0"
          disabled={isGenerating}
        />
        <Button
          type="submit"
          disabled={!prompt.trim() || isGenerating}
          className="absolute right-1 top-1/2 -translate-y-1/2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full h-8 w-8 p-0"
        >
          <ArrowUp className="w-4 h-4" />
        </Button>
      </div>
    </form>
  );
};
