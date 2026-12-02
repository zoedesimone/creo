import { Grid, Sliders, Palette, Lightbulb, Sparkles, Image, Check } from "lucide-react";
import { type WorkflowStage } from "./StageNavigator";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarHeader,
  SidebarFooter,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { HistoryStrip } from "./HistoryStrip";

interface HistoryItem {
  id: string;
  url: string;
  prompt: string;
  timestamp: number;
}

interface AppSidebarProps {
  currentStage: WorkflowStage;
  completedStages: WorkflowStage[];
  onStageChange: (stage: WorkflowStage) => void;
  history: HistoryItem[];
  currentId: string | null;
  onSelectHistory: (item: HistoryItem) => void;
}

const stages = [
  { id: 'thumbnailing' as WorkflowStage, label: 'Layout', icon: Grid },
  { id: 'refinement' as WorkflowStage, label: 'Refine', icon: Sliders },
  { id: 'color' as WorkflowStage, label: 'Color', icon: Palette },
  { id: 'lighting' as WorkflowStage, label: 'Lighting', icon: Lightbulb },
  { id: 'mood' as WorkflowStage, label: 'Mood', icon: Sparkles },
  { id: 'export' as WorkflowStage, label: 'Compose', icon: Image },
];

export function AppSidebar({ 
  currentStage, 
  completedStages, 
  onStageChange,
  history,
  currentId,
  onSelectHistory
}: AppSidebarProps) {
  const currentIndex = stages.findIndex(s => s.id === currentStage);
  const { state } = useSidebar();
  const isCollapsed = state === "collapsed";

  return (
    <Sidebar collapsible="icon" className="border-r border-border bg-gradient-to-b from-primary via-primary to-primary/90 w-30 data-[state=collapsed]:w-14">
      <SidebarHeader className="p-4 flex flex-row items-center justify-between">
        {!isCollapsed && (
          <span className="text-2xl font-bold tracking-wide text-primary-foreground lowercase">creo</span>
        )}
        <SidebarTrigger className="text-primary-foreground hover:bg-primary-foreground/10" />
      </SidebarHeader>

      <ScrollArea className="flex-1">
        <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {stages.map((stage, index) => {
                const isCompleted = completedStages.includes(stage.id);
                const isCurrent = stage.id === currentStage;
                const isAccessible = true;
                const Icon = stage.icon;

                return (
                  <SidebarMenuItem key={stage.id}>
                    <SidebarMenuButton
                      onClick={() => isAccessible && onStageChange(stage.id)}
                      disabled={!isAccessible}
                      className={`
                        w-full justify-start gap-3 py-3 px-4 text-base
                        ${isCurrent 
                          ? 'bg-primary-foreground/20 text-primary-foreground font-medium' 
                          : 'text-primary-foreground/80 hover:bg-primary-foreground/10 hover:text-primary-foreground'
                        }
                        ${!isAccessible && 'opacity-50 cursor-not-allowed'}
                      `}
                    >
                      <Icon className="w-5 h-5" />
                      {!isCollapsed && <span>{stage.label}</span>}
                      {!isCollapsed && isCompleted && !isCurrent && (
                        <Check className="w-4 h-4 ml-auto" />
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {!isCollapsed && history.length > 0 && (
          <SidebarGroup className="mt-4">
            <SidebarGroupLabel className="text-primary-foreground/80 text-sm mb-2 px-4">
              History
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <div className="space-y-2 px-4 pb-4">
                {history.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => onSelectHistory(item)}
                    className={`w-full h-16 rounded-lg overflow-hidden border-2 transition-all hover:scale-105 ${
                      currentId === item.id
                        ? "border-primary-foreground shadow-md"
                        : "border-transparent hover:border-primary-foreground/50"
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
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        </SidebarContent>
      </ScrollArea>
    </Sidebar>
  );
}
