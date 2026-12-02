import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type LightSource } from "@/components/LightingEditor";
import { Sunrise, Sun, Sunset, Moon, ScanSearch, Loader2, Lightbulb, Flame, Monitor, LampDesk, ChevronDown, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export interface DetectedObject {
  type: string;
  label: string;
  description: string;
  approxX: number;
  approxY: number;
}

const LIGHT_COLORS = [
  { fill: 'rgba(255, 200, 0, 0.3)', stroke: 'rgba(255, 200, 0, 0.8)', name: 'Yellow' },
  { fill: 'rgba(255, 120, 0, 0.3)', stroke: 'rgba(255, 120, 0, 0.8)', name: 'Orange' },
  { fill: 'rgba(100, 200, 255, 0.3)', stroke: 'rgba(100, 200, 255, 0.8)', name: 'Blue' },
  { fill: 'rgba(200, 100, 255, 0.3)', stroke: 'rgba(200, 100, 255, 0.8)', name: 'Purple' },
  { fill: 'rgba(0, 255, 150, 0.3)', stroke: 'rgba(0, 255, 150, 0.8)', name: 'Green' },
];

const TIME_OF_DAY = [
  { icon: Sunrise, label: "Dawn", key: "dawn" },
  { icon: Sun, label: "Day", key: "day" },
  { icon: Sunset, label: "Sunset", key: "sunset" },
  { icon: Moon, label: "Night", key: "night" },
] as const;

const LIGHT_SOURCE_OPTIONS = [
  { icon: Sun, label: "Natural light", key: "natural", desc: "Sunlight through windows & openings" },
  { icon: LampDesk, label: "Lamps", key: "lamps", desc: "Table lamps, floor lamps, wall sconces" },
  { icon: Lightbulb, label: "Ceiling lights", key: "ceiling", desc: "Overhead & ceiling-mounted fixtures" },
  { icon: Flame, label: "Candles / Fire", key: "fire", desc: "Candles, fireplaces, torches" },
  { icon: Monitor, label: "Screens / Neon", key: "screens", desc: "Monitors, TVs, neon signs" },
] as const;

const buildSceneLightingPrompt = (timeOfDay: string | null, activeSources: string[]): string => {
  const parts: string[] = [];
  if (timeOfDay === "dawn") parts.push("Set the scene to early dawn/sunrise with soft pink and orange light on the horizon, cool blue shadows, and a gentle warm glow.");
  else if (timeOfDay === "day") parts.push("Set the scene to bright midday with strong neutral white light from above, short well-defined shadows, and even illumination.");
  else if (timeOfDay === "sunset") parts.push("Set the scene to golden hour/sunset with warm golden-orange light streaming from one side, long dramatic shadows, and rich amber tones.");
  else if (timeOfDay === "night") parts.push("Set the scene to nighttime with dark blue ambient light and deep shadows. Only artificial light sources should provide illumination.");
  if (activeSources.includes("natural")) parts.push("Stream warm natural sunlight through any windows or openings, creating visible light rays, warm highlights on surfaces, and natural shadows cast by window frames.");
  if (activeSources.includes("lamps")) parts.push("Turn on all visible lamps (table lamps, floor lamps, wall sconces). Each lamp should cast realistic warm illumination and shadows appropriate to its position.");
  if (activeSources.includes("ceiling")) parts.push("Turn on all ceiling lights and overhead fixtures. They should cast even downward illumination with appropriate shadows beneath objects.");
  if (activeSources.includes("fire")) parts.push("Add warm, flickering candlelight or fireplace glow from any candles, fireplaces, or fire sources. Create a warm orange-yellow glow with soft dancing shadows.");
  if (activeSources.includes("screens")) parts.push("Add cool artificial light emanating from any screens, monitors, neon signs, or electronic displays. Create colored light spill on nearby surfaces.");
  parts.push("Keep the same art style.");
  return parts.join(" ");
};

const OBJECT_ICONS: Record<string, typeof Lightbulb> = {
  window: Sun,
  lamp: LampDesk,
  ceiling_light: Lightbulb,
  candle: Flame,
  fireplace: Flame,
  screen: Monitor,
  neon: Monitor,
  lantern: Lightbulb,
  other: Lightbulb,
};

interface LightingControlsProps {
  lightSources: LightSource[];
  activeLightId: string;
  onLightSourcesChange: (sources: LightSource[]) => void;
  onActiveLightChange: (id: string) => void;
  onApply: (sources: LightSource[], customPrompt?: string) => void;
  isApplying: boolean;
  currentImage?: string | null;
  onStartRegionSelect?: (object: DetectedObject) => void;
  preserveColors?: boolean;
  onPreserveColorsChange?: (value: boolean) => void;
}

export const LightingControls = ({
  lightSources,
  activeLightId,
  onLightSourcesChange,
  onActiveLightChange,
  onApply,
  isApplying,
  currentImage,
  onStartRegionSelect,
  preserveColors = true,
  onPreserveColorsChange,
}: LightingControlsProps) => {
  const [customPrompt, setCustomPrompt] = useState("");
  const [detectedObjects, setDetectedObjects] = useState<DetectedObject[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [selectedTimeOfDay, setSelectedTimeOfDay] = useState<string | null>(null);
  const [activeLightSources, setActiveLightSources] = useState<string[]>([]);

  // Section open states
  const [sceneOpen, setSceneOpen] = useState(true);
  const [gizmosOpen, setGizmosOpen] = useState(false);
  const [detectOpen, setDetectOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);

  const activeLight = lightSources.find(l => l.id === activeLightId);

  // Count active inputs for summary
  const hasSceneInputs = !!selectedTimeOfDay || activeLightSources.length > 0;
  const hasGizmoInputs = lightSources.length > 0;
  const hasCustomInput = customPrompt.trim().length > 0;
  const hasAnyInput = hasSceneInputs || hasGizmoInputs || hasCustomInput;

  const updateActiveLight = (updates: Partial<LightSource>) => {
    if (!activeLight) return;
    onLightSourcesChange(lightSources.map(light =>
      light.id === activeLightId ? { ...light, ...updates } : light
    ));
  };

  const handleAnalyzeScene = async () => {
    if (!currentImage) { toast.error("No image available to analyze"); return; }
    setIsAnalyzing(true);
    try {
      const { data, error } = await supabase.functions.invoke('detect-scene-lights', {
        body: { imageUrl: currentImage },
      });
      if (error) throw error;
      setDetectedObjects(data.objects || []);
      setHasAnalyzed(true);
      if ((data.objects || []).length === 0) toast.info("No light sources detected in the scene");
      else toast.success(`Detected ${data.objects.length} light source(s)`);
    } catch (err: any) {
      console.error("Scene analysis error:", err);
      toast.error(err.message || "Failed to analyze scene");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleUnifiedApply = () => {
    // Build combined prompt from all active sections
    const promptParts: string[] = [];

    if (hasSceneInputs) {
      promptParts.push(buildSceneLightingPrompt(selectedTimeOfDay, activeLightSources));
    }

    if (hasCustomInput) {
      promptParts.push(customPrompt.trim());
    }

    const combinedPrompt = promptParts.length > 0 ? promptParts.join(" ") : undefined;
    onApply(lightSources, combinedPrompt);

    if (hasCustomInput) setCustomPrompt("");
  };

  const SectionHeader = ({ title, badge, open, onToggle }: { title: string; badge?: string; open: boolean; onToggle: () => void }) => (
    <button
      onClick={onToggle}
      className="w-full flex items-center justify-between py-2 text-sm font-semibold hover:text-foreground/80 transition-colors"
    >
      <div className="flex items-center gap-2">
        <span>{title}</span>
        {badge && (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
            {badge}
          </span>
        )}
      </div>
      <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );

  return (
    <div className="space-y-1">
      {/* Exposure - always visible */}
      <div className="pb-3">
        <Label className="text-xs font-medium">
          Exposure: {lightSources[0]?.exposure ?? 0}
        </Label>
        <Slider
          min={-100}
          max={100}
          step={5}
          value={[lightSources[0]?.exposure ?? 0]}
          onValueChange={([value]) => {
            onLightSourcesChange(lightSources.map((light, i) =>
              i === 0 ? { ...light, exposure: value } : light
            ));
          }}
          className="mt-1.5"
        />
        <p className="text-xs text-muted-foreground mt-1">
          {(lightSources[0]?.exposure ?? 0) > 15 ? 'Brighter' : (lightSources[0]?.exposure ?? 0) < -15 ? 'Darker' : 'Neutral'}
        </p>
      </div>

      {onPreserveColorsChange && (
        <div className="pb-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="preserve-colors" className="text-xs font-medium">
              Preserve colors
            </Label>
            <Switch
              id="preserve-colors"
              checked={preserveColors}
              onCheckedChange={onPreserveColorsChange}
            />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Keeps the colors from the Color stage and only adds light and shadow. Turn off for colored light, such as sunset.
          </p>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground pb-2">
        Use any combination of the sections below to describe your lighting. All are optional.
      </p>

      {/* === Scene Lighting (collapsible) === */}
      <div className="border-t border-border">
        <SectionHeader
          title="Scene Lighting"
          badge={hasSceneInputs ? `${(selectedTimeOfDay ? 1 : 0) + activeLightSources.length} active` : undefined}
          open={sceneOpen}
          onToggle={() => setSceneOpen(!sceneOpen)}
        />
        {sceneOpen && (
          <div className="pb-3 space-y-3">
            {/* Time of Day */}
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Time of Day</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {TIME_OF_DAY.map(({ icon: Icon, label, key }) => (
                  <Button
                    key={key}
                    variant={selectedTimeOfDay === key ? 'default' : 'outline'}
                    size="sm"
                    disabled={isApplying}
                    onClick={() => setSelectedTimeOfDay(selectedTimeOfDay === key ? null : key)}
                    className="flex flex-col items-center gap-1 h-auto py-2 text-[11px]"
                  >
                    <Icon className="!size-4" />
                    <span>{label}</span>
                  </Button>
                ))}
              </div>
            </div>

            {/* Light Sources to Activate */}
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Activate Sources</Label>
              <div className="space-y-1">
                {LIGHT_SOURCE_OPTIONS.map(({ icon: Icon, label, key, desc }) => {
                  const isActive = activeLightSources.includes(key);
                  return (
                    <button
                      key={key}
                      disabled={isApplying}
                      onClick={() => setActiveLightSources(prev => isActive ? prev.filter(k => k !== key) : [...prev, key])}
                      className={`w-full flex items-center gap-2 p-2 rounded-lg border transition-colors text-left disabled:opacity-50 ${
                        isActive ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
                      }`}
                    >
                      <Icon className={`size-4 flex-shrink-0 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium">{label}</div>
                        <div className="text-[10px] text-muted-foreground">{desc}</div>
                      </div>
                      {isActive && <span className="text-xs text-primary">✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* === Light Gizmos (collapsible) === */}
      <div className="border-t border-border">
        <SectionHeader
          title="Light Gizmos"
          badge={lightSources.length > 0 ? `${lightSources.length} light${lightSources.length !== 1 ? 's' : ''}` : undefined}
          open={gizmosOpen}
          onToggle={() => setGizmosOpen(!gizmosOpen)}
        />
        {gizmosOpen && (
          <div className="pb-3 space-y-3">
            {lightSources.length === 0 && (
              <p className="text-xs text-muted-foreground py-2">No light gizmos on canvas. Add one below to position lights manually.</p>
            )}

            {/* Light Sources List */}
            {lightSources.length > 0 && (
              <div className="space-y-1.5">
                {lightSources.map((light, index) => (
                  <div
                    key={light.id}
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                      light.id === activeLightId ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
                    }`}
                    onClick={() => onActiveLightChange(light.id)}
                  >
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: LIGHT_COLORS[index % LIGHT_COLORS.length].stroke }} />
                    <span className="flex-1 text-sm font-medium">{light.name}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        const newSources = lightSources.filter(l => l.id !== light.id);
                        onLightSourcesChange(newSources);
                        if (light.id === activeLightId && newSources.length > 0) onActiveLightChange(newSources[0].id);
                      }}
                      className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                    >×</Button>
                  </div>
                ))}
              </div>
            )}

            {lightSources.length < 5 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const newId = lightSources.length === 0 ? '1' : String(Math.max(...lightSources.map(l => parseInt(l.id))) + 1);
                  const newLight: LightSource = {
                    id: newId, name: `Light ${newId}`, lightX: 0.5, lightY: 0.5,
                    angle: 135, lightType: 'directional', coneAngle: 30, intensity: 70,
                  };
                  onLightSourcesChange([...lightSources, newLight]);
                  onActiveLightChange(newId);
                  if (!gizmosOpen) setGizmosOpen(true);
                }}
                className="w-full"
              >+ Add Light Source</Button>
            )}

            {/* Active light controls */}
            {activeLight && (
              <>
                <div>
                  <Label className="text-xs font-medium mb-1.5 block">Type</Label>
                  <TooltipProvider delayDuration={200}>
                    <div className="flex gap-1.5">
                      {([
                        { type: 'directional' as const, desc: 'Natural light, e.g. daylight from a window' },
                        { type: 'spot' as const, desc: 'Focused beam, e.g. desk lamp or flashlight' },
                        { type: 'point' as const, desc: 'Omnidirectional glow, e.g. candle or bare bulb' },
                      ]).map(({ type, desc }) => (
                        <Tooltip key={type}>
                          <TooltipTrigger asChild>
                            <Button
                              variant={activeLight.lightType === type ? 'default' : 'outline'}
                              size="sm"
                              onClick={() => updateActiveLight({ lightType: type })}
                              className="flex-1 text-xs"
                            >{type.charAt(0).toUpperCase() + type.slice(1)}</Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-[200px] text-center"><p>{desc}</p></TooltipContent>
                        </Tooltip>
                      ))}
                    </div>
                  </TooltipProvider>
                </div>

                {activeLight.lightType === 'spot' && (
                  <div>
                    <Label className="text-xs font-medium">Cone Angle: {activeLight.coneAngle}°</Label>
                    <Slider min={10} max={90} step={5} value={[activeLight.coneAngle]} onValueChange={([v]) => updateActiveLight({ coneAngle: v })} className="mt-1.5" />
                  </div>
                )}

                <div>
                  <Label className="text-xs font-medium">Intensity: {activeLight.intensity}%</Label>
                  <Slider min={20} max={100} step={5} value={[activeLight.intensity]} onValueChange={([v]) => updateActiveLight({ intensity: v })} className="mt-1.5" />
                </div>

                <div className="text-[10px] text-muted-foreground space-y-0.5">
                  <p>• Drag circle to position light</p>
                  {activeLight.lightType === 'point' ? (
                    <p>• Circle size reflects intensity</p>
                  ) : (
                    <p>• Drag arrow tip to change direction</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* === Detect Objects (collapsible) === */}
      <div className="border-t border-border">
        <SectionHeader
          title="Detect Light Sources"
          badge={detectedObjects.length > 0 ? `${detectedObjects.length} found` : undefined}
          open={detectOpen}
          onToggle={() => setDetectOpen(!detectOpen)}
        />
        {detectOpen && (
          <div className="pb-3 space-y-2">
            <p className="text-[10px] text-muted-foreground">
              AI detects light sources in your scene. Click one to select its region.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={handleAnalyzeScene}
              disabled={isAnalyzing || isApplying || !currentImage}
              className="w-full"
            >
              {isAnalyzing ? (
                <><Loader2 className="!size-4 animate-spin mr-1" />Analyzing...</>
              ) : (
                <><ScanSearch className="!size-4 mr-1" />{hasAnalyzed ? "Re-analyze" : "Analyze Scene"}</>
              )}
            </Button>
            {detectedObjects.length > 0 && (
              <div className="space-y-1">
                {detectedObjects.map((obj, i) => {
                  const Icon = OBJECT_ICONS[obj.type] || Lightbulb;
                  return (
                    <button
                      key={i}
                      onClick={() => onStartRegionSelect?.(obj)}
                      disabled={isApplying}
                      className="w-full flex items-center gap-2 p-2 rounded-lg border border-border hover:bg-accent/50 hover:border-primary/50 transition-colors text-left disabled:opacity-50"
                    >
                      <Icon className="size-4 text-muted-foreground flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium truncate">{obj.label}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{obj.description}</div>
                      </div>
                      <span className="text-[10px] text-muted-foreground flex-shrink-0">Select →</span>
                    </button>
                  );
                })}
              </div>
            )}
            {hasAnalyzed && detectedObjects.length === 0 && (
              <p className="text-xs text-muted-foreground italic">No light sources detected.</p>
            )}
          </div>
        )}
      </div>

      {/* === Custom Prompt (collapsible) === */}
      <div className="border-t border-border">
        <SectionHeader
          title="Custom Prompt"
          badge={hasCustomInput ? "active" : undefined}
          open={customOpen}
          onToggle={() => setCustomOpen(!customOpen)}
        />
        {customOpen && (
          <div className="pb-3">
            <Textarea
              value={customPrompt}
              onChange={e => setCustomPrompt(e.target.value)}
              placeholder="e.g. 'warm golden hour sunlight from the left with long shadows'"
              className="min-h-[70px] text-sm resize-none"
              disabled={isApplying}
            />
          </div>
        )}
      </div>

      {/* === Unified Apply Button === */}
      <div className="pt-2 border-t border-border">
        <Button
          onClick={handleUnifiedApply}
          disabled={isApplying}
          className="w-full"
          size="lg"
        >
          {isApplying ? (
            <><Loader2 className="!size-4 animate-spin mr-2" />Applying Lighting...</>
          ) : (
            <><Sparkles className="!size-4 mr-2" />Apply Lighting</>
          )}
        </Button>
      </div>
    </div>
  );
};
