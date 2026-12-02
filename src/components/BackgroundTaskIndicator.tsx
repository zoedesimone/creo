import { Loader2 } from "lucide-react";

export interface BackgroundTask {
  id: string;
  label: string;
}

interface BackgroundTaskIndicatorProps {
  tasks: BackgroundTask[];
}

export const BackgroundTaskIndicator = ({ tasks }: BackgroundTaskIndicatorProps) => {
  if (tasks.length === 0) return null;

  return (
    <div className="fixed bottom-20 right-4 z-50 flex flex-col gap-2 items-end">
      {tasks.map((task) => (
        <div
          key={task.id}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary/90 backdrop-blur-md border border-primary shadow-lg shadow-primary/25 animate-in fade-in slide-in-from-right-2 duration-300"
        >
          <Loader2 className="h-4 w-4 animate-spin text-primary-foreground" />
          <span className="text-sm font-medium text-primary-foreground whitespace-nowrap">{task.label}</span>
        </div>
      ))}
    </div>
  );
};
