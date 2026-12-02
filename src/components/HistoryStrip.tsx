import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { History } from "lucide-react";

interface HistoryItem {
  id: string;
  url: string;
  prompt: string;
  timestamp: number;
}

interface HistoryStripProps {
  history: HistoryItem[];
  currentId: string | null;
  onSelect: (item: HistoryItem) => void;
}

export const HistoryStrip = ({ history, currentId, onSelect }: HistoryStripProps) => {
  if (history.length === 0) {
    return null;
  }

  return (
    <div className="w-full">
      <label className="text-xs font-medium mb-1 block">Edit history</label>
      <ScrollArea className="w-full whitespace-nowrap rounded-2xl border-2 border-primary bg-card p-3">
        <div className="flex gap-3">
          {history.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelect(item)}
              className={`flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border-2 transition-all hover:scale-105 ${
                currentId === item.id
                  ? "border-primary shadow-md"
                  : "border-transparent hover:border-primary/50"
              }`}
            >
              <img
                src={item.url}
                alt={item.prompt}
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </div>
  );
};
