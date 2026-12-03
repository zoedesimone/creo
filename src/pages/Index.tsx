import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { computeDiff, compositeStack, opaqueComposite, hasWhiteBackground, type CompositeLayer } from "@/lib/diffComposite";
import { type DetectedObject } from "@/components/LightingControls";
import { type RegionSelection } from "@/components/LightingEditor";
import { exampleWorkflows } from "@/data/exampleWorkflows";
import { type WorkflowStage } from "@/components/StageNavigator";
import { ThumbnailStage } from "./stages/ThumbnailStage";
import { RefinementStage, type RefinementStageHandle } from "./stages/RefinementStage";
import { RefinementBar } from "@/components/RefinementBar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Undo2, Redo2 } from "lucide-react";
import { ColorStage } from "./stages/ColorStage";
import { type ColorEditorHandle } from "@/components/ColorEditor";
import { StyleStage } from "./stages/StyleStage";
import { StyleSelector } from "@/components/StyleSelector";
import { LightingStage } from "./stages/LightingStage";
import { LightingControls } from "@/components/LightingControls";
import { ExportStage } from "./stages/ExportStage";
import { LeftToolbar, type ToolType, type EditorMode } from "@/components/LeftToolbar";
import { RightPanel, type RightPanelTab } from "@/components/RightPanel";
import { LayerPanel, type LayerVisibility, type LayerState } from "@/components/LayerPanel";
import { PROPAGATION_ORDER } from "@/types/stageHistory";
import { ReasoningBadge } from "@/components/ReasoningBadge";
import { BottomTimeline } from "@/components/BottomTimeline";
import { StartPage, type LayoutMode } from "@/pages/StartPage";
import { WalkthroughOverlay } from "@/components/WalkthroughOverlay";
import { BackgroundTaskIndicator, type BackgroundTask } from "@/components/BackgroundTaskIndicator";
import { ColorPaletteSelector } from "@/components/ColorPaletteSelector";
import { AIColorPaletteSelector } from "@/components/AIColorPaletteSelector";
import { toast } from "sonner";
import { lockColors } from "@/lib/colorLock";
import {
  type AppliedStageSettings,
  type RefinementStageSettings,
  type ColorStageSettings,
  type LightingStageSettings,
  type StyleStageSettings,
  getAppliedDownstreamStages,
  getDownstreamStages } from
"@/types/stageHistory";

export interface HistoryItem {
  id: string;
  url: string;           // For diff layers: the transparent diff PNG. For base layers: the full image.
  fullUrl?: string;       // Cached composite up to this point (for thumbnails & AI input)
  parentId?: string | null; // ID of the layer this diff was computed against
  isDiff?: boolean;        // false for base images (default), true for edit diffs
  colorDiffUrl?: string;   // Raw color canvas layer for non-destructive restore
  prompt: string;
  timestamp: number;
  stage: WorkflowStage;
  version?: number;
  reasoning?: string;
  stageSettings?: import("@/types/stageHistory").StageSettingsSnapshot;
}

const DEFAULT_PALETTE = ["#E0F2FE", "#BAE6FD", "#7DD3FC", "#38BDF8", "#0EA5E9", "#0284C7"];

/** Convert any image URL (relative, absolute, or data:) to a data URL so edge functions can consume it. */
const toDataUrl = (url: string): Promise<string> => {
  if (url.startsWith("data:")) return Promise.resolve(url);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = reject;
    img.src = url.startsWith("http") ? url : `${window.location.origin}${url}`;
  });
};

/** Composite AI result with original image using a mask, preserving non-masked areas pixel-perfect. */
const compositeWithMask = (originalUrl: string, aiResultUrl: string, maskUrl: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const origImg = new Image();
    const aiImg = new Image();
    const maskImg = new Image();
    origImg.crossOrigin = "anonymous";
    aiImg.crossOrigin = "anonymous";
    maskImg.crossOrigin = "anonymous";

    let loaded = 0;
    const onLoad = () => {
      loaded++;
      if (loaded < 3) return;
      const w = origImg.naturalWidth;
      const h = origImg.naturalHeight;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;

      // Draw original as base
      ctx.drawImage(origImg, 0, 0, w, h);

      // Get mask to determine blend regions (transparent = editable)
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mCtx = maskCanvas.getContext("2d")!;
      mCtx.drawImage(maskImg, 0, 0, w, h);
      const maskData = mCtx.getImageData(0, 0, w, h);

      // Get AI result pixels
      const aiCanvas = document.createElement("canvas");
      aiCanvas.width = w;
      aiCanvas.height = h;
      const aCtx = aiCanvas.getContext("2d")!;
      aCtx.drawImage(aiImg, 0, 0, w, h);
      const aiData = aCtx.getImageData(0, 0, w, h);

      // Get original pixels
      const origData = ctx.getImageData(0, 0, w, h);

      // Blend: where mask alpha < 255 (transparent = editable), use AI pixels
      for (let i = 0; i < maskData.data.length; i += 4) {
        const maskAlpha = maskData.data[i + 3];
        if (maskAlpha < 255) {
          const blend = 1 - maskAlpha / 255; // 0 = fully opaque mask (keep original), 1 = fully transparent (use AI)
          origData.data[i] = Math.round(origData.data[i] * (1 - blend) + aiData.data[i] * blend);
          origData.data[i + 1] = Math.round(origData.data[i + 1] * (1 - blend) + aiData.data[i + 1] * blend);
          origData.data[i + 2] = Math.round(origData.data[i + 2] * (1 - blend) + aiData.data[i + 2] * blend);
          origData.data[i + 3] = 255;
        }
      }

      ctx.putImageData(origData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };

    origImg.onload = onLoad;
    aiImg.onload = onLoad;
    maskImg.onload = onLoad;
    origImg.onerror = reject;
    aiImg.onerror = reject;
    maskImg.onerror = reject;

    origImg.src = originalUrl.startsWith("http") || originalUrl.startsWith("data:") ? originalUrl : `${window.location.origin}${originalUrl}`;
    aiImg.src = aiResultUrl.startsWith("http") || aiResultUrl.startsWith("data:") ? aiResultUrl : `${window.location.origin}${aiResultUrl}`;
    maskImg.src = maskUrl.startsWith("http") || maskUrl.startsWith("data:") ? maskUrl : `${window.location.origin}${maskUrl}`;
  });
};

const Index = () => {
  // Refs
  const refinementStageRef = useRef<RefinementStageHandle>(null);
  const colorEditorRef = useRef<ColorEditorHandle>(null);

  // Start page state
  const [hasStartedProject, setHasStartedProject] = useState(false);
  const [isViewingExample, setIsViewingExample] = useState(false);
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [showWalkthroughPrompt, setShowWalkthroughPrompt] = useState(false);
  const [canUndoInEditor, setCanUndoInEditor] = useState(false);
  const [canRedoInEditor, setCanRedoInEditor] = useState(false);


  // Workflow state
  const [currentStage, setCurrentStage] = useState<WorkflowStage>('thumbnailing');
  const [completedStages, setCompletedStages] = useState<WorkflowStage[]>([]);
  const [editingTool, setEditingTool] = useState<'refine' | 'color' | 'lighting'>('refine');

  // Keyboard shortcuts for undo/redo
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod || e.key.toLowerCase() !== 'z') return;

      e.preventDefault();
      if (e.shiftKey) {
        if (editingTool === 'color') {
          colorEditorRef.current?.redo();
        } else {
          refinementStageRef.current?.redo();
        }
      } else {
        if (editingTool === 'color') {
          colorEditorRef.current?.undo();
        } else {
          refinementStageRef.current?.undo();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [editingTool]);

  // Left toolbar state
  const [editorMode, setEditorMode] = useState<EditorMode>("sketch");
  const [currentTool, setCurrentTool] = useState<ToolType>("brush");
  const [brushSize, setBrushSize] = useState(25);

  // Right panel state
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>(null);

  // Layers panel state (left toolbar)
  const [layersOpen, setLayersOpen] = useState(true);
  const [referenceOverlayOpacity, setReferenceOverlayOpacity] = useState(0);

  // Thumbnail stage state
  const [thumbnails, setThumbnails] = useState<Array<{id: string;url: string;viewpoint: string;}>>([]);
  const [selectedThumbnail, setSelectedThumbnail] = useState<string | null>(null);
  const [thumbnailPrompt, setThumbnailPrompt] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<'square' | 'widescreen' | 'vertical'>('square');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("variations");

  // Lighting stage state
  const [chiaroscuroImage, setChiaroscuroImage] = useState<string | null>(null);
  const [isConvertingChiaroscuro, setIsConvertingChiaroscuro] = useState(false);
  const [lightingSettings, setLightingSettings] = useState<any | null>(null);
  const [isApplyingLighting, setIsApplyingLighting] = useState(false);
  const [preserveLightingColors, setPreserveLightingColors] = useState(true);
  const [preserveStyleColors, setPreserveStyleColors] = useState(true);
  const [lightSources, setLightSources] = useState<import("@/components/LightingEditor").LightSource[]>([{
    id: '1', name: 'Light 1', lightX: 0.7, lightY: 0.3, angle: 135, lightType: 'directional', coneAngle: 30, intensity: 70
  }]);
  const [activeLightId, setActiveLightId] = useState('1');
  const [regionSelectMode, setRegionSelectMode] = useState(false);
  const [pendingRegionObject, setPendingRegionObject] = useState<DetectedObject | null>(null);

  // Style stage state
  const [selectedStyle, setSelectedStyle] = useState<string | null>(null);
  const [isApplyingStyle, setIsApplyingStyle] = useState(false);

  // Color stage state
  const [colorDataUrl, setColorDataUrl] = useState<string | null>(null);
  const [isAutocompletingColor, setIsAutocompletingColor] = useState(false);
  const [aiColorPalettes, setAiColorPalettes] = useState<Array<{id: string;label: string;description: string;colors: string[];}>>([]);
  const [isGeneratingColorPalettes, setIsGeneratingColorPalettes] = useState(false);
  const [colorThumbnails, setColorThumbnails] = useState<Array<{id: string;url: string;}>>([]);
  const [selectedPalette, setSelectedPalette] = useState<string[]>([]);
  const [selectedColor, setSelectedColor] = useState("#000000");
  const [selectedAIPalette, setSelectedAIPalette] = useState<string | null>(null);

  // Image state
  const [currentImage, setCurrentImage] = useState<string | null>(null);
  const [currentPrompt, setCurrentPrompt] = useState<string>("");
  const [maskDataUrl, setMaskDataUrl] = useState<string | null>(null);
  const [wholeImageSelected, setWholeImageSelected] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  // Export stage state
  const [selectedExportImages, setSelectedExportImages] = useState<{
    thumbnailing: HistoryItem | null;
    refinement: HistoryItem | null;
    color: HistoryItem | null;
    lighting: HistoryItem | null;
  }>({
    thumbnailing: null,
    refinement: null,
    color: null,
    lighting: null
  });
  const [finalComposite, setFinalComposite] = useState<string | null>(null);
  const [isGeneratingComposite, setIsGeneratingComposite] = useState(false);

  // Loading states
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [isUpscaling, setIsUpscaling] = useState(false);
  const [isPropagating, setIsPropagating] = useState(false);
  const [propagationSelections, setPropagationSelections] = useState<Record<string, string>>({});
  const [isDecomposing, setIsDecomposing] = useState(false);

  // Applied stage settings for downstream propagation
  const [appliedSettings, setAppliedSettings] = useState<AppliedStageSettings>({});
  const [versionCounter, setVersionCounter] = useState(1);
  const [lastReasoning, setLastReasoning] = useState<string | null>(null);
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>({});

  // Compute whether downstream re-apply is available
  // Also check history for stages that have saved stageSettings (from prior sessions)
  const effectiveSettings: AppliedStageSettings = { ...appliedSettings };
  if (!effectiveSettings.refinement) {
    const refItem = [...history].reverse().find((h) => h.stage === 'refinement' && h.stageSettings);
    if (refItem?.stageSettings) effectiveSettings.refinement = refItem.stageSettings as RefinementStageSettings;
  }
  if (!effectiveSettings.color) {
    const colItem = [...history].reverse().find((h) => h.stage === 'color' && h.stageSettings);
    if (colItem?.stageSettings) effectiveSettings.color = colItem.stageSettings as ColorStageSettings;
  }
  if (!effectiveSettings.lighting) {
    const litItem = [...history].reverse().find((h) => h.stage === 'lighting' && h.stageSettings);
    if (litItem?.stageSettings) effectiveSettings.lighting = litItem.stageSettings as LightingStageSettings;
  }
  if (!effectiveSettings.style) {
    const styleItem = [...history].reverse().find((h) => h.stage === 'mood' && h.stageSettings);
    if (styleItem?.stageSettings) effectiveSettings.style = styleItem.stageSettings as StyleStageSettings;
  }
  // Layers made without saved settings (example workflows, chiaroscuro
  // conversion) still propagate: these stages re-apply by matching the
  // previous layer's image, so default settings are enough.
  const hasLayer = (stage: WorkflowStage) => history.some((h) => h.stage === stage && (h.fullUrl || h.url));
  if (!effectiveSettings.color && hasLayer('color')) {
    effectiveSettings.color = { type: 'manual-save', palette: [] };
  }
  if (!effectiveSettings.lighting && hasLayer('lighting')) {
    effectiveSettings.lighting = { lightSources: [] };
  }
  if (!effectiveSettings.style && hasLayer('mood')) {
    effectiveSettings.style = { styleId: 'custom', styleLabel: 'previous style', styleDescription: '' };
  }
  const allDownstream = getDownstreamStages(currentStage);
  const canPropagate = allDownstream.length > 0 && !isPropagating;

  // Find topmost applied layer above refinement for semi-transparent overlay
  const overlayForRefine = useMemo(() => {
    const stageOrder: WorkflowStage[] = ['mood', 'lighting', 'color'];
    for (const stage of stageOrder) {
      const item = [...history].reverse().find(h => h.stage === stage && (h.fullUrl || h.url));
      if (item) return item.fullUrl || item.url;
    }
    return undefined;
  }, [history]);

  // Find lighting layer overlay for color stage
  const overlayForColor = useMemo(() => {
    const stageOrder: WorkflowStage[] = ['mood', 'lighting'];
    for (const stage of stageOrder) {
      const item = [...history].reverse().find(h => h.stage === stage && (h.fullUrl || h.url));
      if (item) return item.fullUrl || item.url;
    }
    return undefined;
  }, [history]);

  const backgroundTasks = [
    isGenerating && { id: "generating", label: "Generating thumbnails..." },
    isRefining && { id: "refining", label: "Refining image..." },
    isUpscaling && { id: "upscaling", label: "Upscaling to high-res..." },
    isPropagating && { id: "propagating", label: "Propagating changes to downstream layers..." },
    isApplyingLighting && { id: "lighting", label: "Applying lighting..." },
    isApplyingStyle && { id: "style", label: "Applying style..." },
    isAutocompletingColor && { id: "color", label: "Processing colors..." },
    isConvertingChiaroscuro && { id: "chiaroscuro", label: "Converting to chiaroscuro..." },
    isDecomposing && { id: "decomposing", label: "Decomposing image..." },
    isGeneratingComposite && { id: "composite", label: "Generating composite..." },
  ].filter(Boolean) as BackgroundTask[];

  const isEditingPhase = currentStage === 'refinement' || currentStage === 'color' || currentStage === 'lighting';


  // Auto-propagation: after a stage completes, re-apply downstream stages automatically
  // Accepts optional newImage to avoid stale closure issues when called right after setCurrentImage
  const triggerAutoPropagation = useCallback((fromStage: WorkflowStage, newImage?: string) => {
    const downstream = getAppliedDownstreamStages(fromStage, effectiveSettings);
    if (downstream.length > 0 && !isPropagating) {
      console.log("[AutoPropagate] Triggering from", fromStage, "→", downstream);
      setTimeout(() => handlePropagateDownstream(effectiveSettings, fromStage, undefined, newImage), 200);
    }
  }, [effectiveSettings, isPropagating]);

  // Helper: select the topmost (latest) layer for a given stage
  const selectTopLayerForStage = useCallback((stage: WorkflowStage) => {
    const items = history.filter(h => h.stage === stage && h.url);
    if (items.length > 0) {
      const latest = items[items.length - 1];
      // Don't force a switch if we're already viewing this layer
      if (latest.id === currentId) return;
      handleSelectHistory(latest);
    }
  }, [history, currentId]);

  // Ensure a refinement layer exists (auto-create from the COMMITTED thumbnail, not latest browsed)
  const ensureRefinementLayer = useCallback(() => {
    const hasRefinement = history.some(h => h.stage === 'refinement' && h.url);
    if (hasRefinement) return;
    // Find the committed thumbnail — the one that was selected when the user started editing
    const committedThumbnail = selectedThumbnail
      ? history.find(h => h.stage === 'thumbnailing' && h.url && (h.id === selectedThumbnail || h.id === `img-${selectedThumbnail}`))
      : null;
    const source = committedThumbnail || history.filter(h => h.stage === 'thumbnailing' && h.url).slice(-1)[0];
    if (!source) return;
    const newId = `refine-auto-${Date.now()}`;
    const newItem: HistoryItem = {
      id: newId,
      url: source.url,
      prompt: source.prompt || 'Auto-created refinement layer',
      timestamp: Date.now(),
      stage: 'refinement',
    };
    setHistory(prev => [...prev, newItem]);
    handleCompleteStage('refinement');
  }, [history, selectedThumbnail]);

  // Switch editing tool (updates internal stage + right panel, no full stage transition)
  const switchEditingTool = (tool: 'refine' | 'color' | 'lighting') => {
    // Auto-save pending brush strokes when leaving refine tool
    if (editingTool === 'refine' && tool !== 'refine') {
      refinementStageRef.current?.flushAutoSave();
    }
    // Auto-save color composite when leaving color tool
    if (editingTool === 'color' && tool !== 'color') {
      colorEditorRef.current?.saveState?.();
    }
    // Ensure refinement layer exists if skipping ahead
    if (tool !== 'refine') ensureRefinementLayer();
    setEditingTool(tool);
    const stageMap: Record<string, WorkflowStage> = { refine: 'refinement', color: 'color', lighting: 'lighting' };
    const targetStage = stageMap[tool];
    setCurrentStage(targetStage);
    setRightPanelTab(tool === 'refine' ? 'refine' : tool === 'color' ? 'color' : 'lighting');
    // Auto-navigate to the topmost layer for that stage
    selectTopLayerForStage(targetStage);
    if (tool === 'color' && aiColorPalettes.length === 0 && !isGeneratingColorPalettes) {
      handleGenerateColorPalettes();
    }
  };

  const handleStageChange = (newStage: WorkflowStage) => {
    // Auto-save pending brush strokes when leaving refine stage
    if (currentStage === 'refinement' && newStage !== 'refinement') {
      refinementStageRef.current?.flushAutoSave();
    }
    // Auto-save color composite when leaving color stage
    if (currentStage === 'color' && newStage !== 'color') {
      colorEditorRef.current?.saveState?.();
    }

    // If navigating to an editing stage, enter editing phase with the right tool
    if (newStage === 'refinement' || newStage === 'color' || newStage === 'lighting') {
      ensureRefinementLayer();
      const toolMap: Record<string, 'refine' | 'color' | 'lighting'> = { refinement: 'refine', color: 'color', lighting: 'lighting' };
      setEditingTool(toolMap[newStage]);
      setCurrentStage(newStage);
      setRightPanelTab(toolMap[newStage] === 'refine' ? 'refine' : toolMap[newStage] === 'color' ? 'color' : 'lighting');

      // Only switch the displayed image if the current layer doesn't belong to this stage
      const currentItem = history.find(h => h.id === currentId);
      const alreadyOnCorrectStage = currentItem && currentItem.stage === newStage;
      if (!alreadyOnCorrectStage) {
        const stageItems = history.filter(h => h.stage === newStage && h.url);
        if (stageItems.length > 0) {
          selectTopLayerForStage(newStage);
        } else {
          // No items for this stage yet — restore from refinement or thumbnail
          const fallback = history.filter(h => h.stage === 'refinement' && h.url).slice(-1)[0]
            || history.filter(h => h.stage === 'thumbnailing' && h.url).slice(-1)[0];
          if (fallback) {
            setCurrentImage(fallback.fullUrl || fallback.url);
            setCurrentId(fallback.id);
            setCurrentPrompt(fallback.prompt);
          }
        }
      }
      if (newStage === 'color' && aiColorPalettes.length === 0 && !isGeneratingColorPalettes) {
        handleGenerateColorPalettes();
      }
      return;
    }

    setCurrentStage(newStage);
    if (newStage === 'mood') {
      ensureRefinementLayer();
      setRightPanelTab('style');
      selectTopLayerForStage('mood');
    } else {
      setRightPanelTab(null);
    }
  };

  const handleCompleteStage = (stage: WorkflowStage) => {
    if (!completedStages.includes(stage)) {
      setCompletedStages([...completedStages, stage]);
    }
  };

  // All handler functions preserved from original
  const handleGenerateThumbnails = async (prompt: string) => {
    setIsGenerating(true);
    setThumbnailPrompt(prompt);
    try {
      const { data, error } = await supabase.functions.invoke('generate-thumbnails', {
        body: { prompt, count: 6, aspectRatio, mode: layoutMode }
      });
      if (error) throw error;
      if (data.thumbnails) {
        setThumbnails(data.thumbnails);
        // Add all thumbnails to history so they appear in the Layout lane
        const thumbHistoryItems: HistoryItem[] = data.thumbnails.map((t: any, i: number) => ({
          id: `thumb-${Date.now()}-${i}`,
          url: t.url,
          prompt: t.viewpoint || prompt,
          timestamp: Date.now() + i,
          stage: 'thumbnailing' as WorkflowStage,
        }));
        setHistory(prev => [...prev, ...thumbHistoryItems]);
        toast.success("Generated 6 layout variations");
      }
    } catch (error: any) {
      console.error('Error generating thumbnails:', error);
      toast.error(error.message || "Failed to generate thumbnails");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectThumbnail = (id: string) => {
    setSelectedThumbnail(id);
    const selected = thumbnails.find((t) => t.id === id);
    if (selected) {
      // Only update currentImage when on thumbnailing stage (browsing), not when in editing
      if (currentStage === 'thumbnailing') {
        setCurrentImage(selected.url);
        setCurrentPrompt(thumbnailPrompt);
      }
      // Find or create history item for this thumbnail
      const existing = history.find(h => h.stage === 'thumbnailing' && h.url === selected.url);
      if (existing) {
        if (currentStage === 'thumbnailing') setCurrentId(existing.id);
      } else {
        const newId = `img-${Date.now()}`;
        const newItem: HistoryItem = {
          id: newId,
          url: selected.url,
          prompt: selected.viewpoint,
          timestamp: Date.now(),
          stage: 'thumbnailing'
        };
        if (currentStage === 'thumbnailing') setCurrentId(newId);
        setHistory(prev => [...prev, newItem]);
      }
    }
  };

  const handleStartPageSelect = (id: string) => {
    handleSelectThumbnail(id);
    setHasStartedProject(true);
    handleCompleteStage('thumbnailing');
    setCurrentStage('refinement');
  };

  const handleSelectExample = (workflowId: string) => {
    const workflow = exampleWorkflows.find(w => w.id === workflowId);
    if (!workflow) return;

    // Build history items from the workflow stages
    const exampleHistory: HistoryItem[] = workflow.stages.map((s, i) => ({
      id: `example-${workflowId}-${s.stage}-${i}`,
      url: s.imageUrl,
      prompt: s.description,
      timestamp: Date.now() + i,
      stage: s.stage,
    }));

    // Populate thumbnail grid with layout images
    const layoutStages = workflow.stages.filter(s => s.stage === 'thumbnailing');
    setThumbnails(layoutStages.map((s, i) => ({
      id: `example-${workflowId}-thumbnailing-${i}`,
      url: s.imageUrl,
      viewpoint: s.description,
    })));

    setHistory(exampleHistory);
    setCurrentImage(exampleHistory[0].url);
    setCurrentId(exampleHistory[0].id);
    setCurrentPrompt(workflow.prompt);
    setThumbnailPrompt(workflow.prompt);
    setCompletedStages([...new Set(workflow.stages.map(s => s.stage))]);
    setCurrentStage('thumbnailing');
    setHasStartedProject(true);
    setIsViewingExample(true);
    setShowWalkthroughPrompt(true);
  };

  const handleExitExample = () => {
    setHasStartedProject(false);
    setIsViewingExample(false);
    setWalkthroughActive(false);
    setHistory([]);
    setCurrentImage(null);
    setCurrentId(null);
    setCurrentPrompt("");
    setThumbnailPrompt("");
    setCompletedStages([]);
    setCurrentStage('thumbnailing');
    setThumbnails([]);
    setSelectedThumbnail(null);
  };

  const handleDecomposeImage = async (file: File) => {
    setIsDecomposing(true);
    try {
      // Upload to storage first
      const filename = `upload-${Date.now()}-${crypto.randomUUID()}.${file.name.split('.').pop()}`;
      const { error: uploadError } = await supabase.storage
        .from("sketch-images")
        .upload(filename, file, { contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);

      const { data: { publicUrl } } = supabase.storage
        .from("sketch-images")
        .getPublicUrl(filename);

      // Invoke the decomposition function
      const { data, error } = await supabase.functions.invoke("decompose-image", {
        body: { imageUrl: publicUrl, aspectRatio },
      });
      if (error) throw error;
      if (!data?.stages) throw new Error("No stages returned");

      // Build history from stages
      const decompHistory: HistoryItem[] = data.stages.map(
        (s: { stage: string; imageUrl: string; description: string }, i: number) => ({
          id: `decompose-${s.stage}-${Date.now()}-${i}`,
          url: s.imageUrl,
          prompt: s.description,
          timestamp: Date.now() + i,
          stage: s.stage as WorkflowStage,
        })
      );

      // Estimate light sources from the decomposed lighting image
      const lightingItem = decompHistory.find(h => h.stage === "lighting");
      let estimatedLights: import("@/components/LightingEditor").LightSource[] | null = null;
      if (lightingItem) {
        try {
          toast.info("Estimating light sources...");
          const { data: estData, error: estError } = await supabase.functions.invoke("estimate-lighting", {
            body: { imageUrl: lightingItem.url }
          });
          if (!estError && estData?.lightSources) {
            estimatedLights = estData.lightSources;
            console.log("[Decompose] Estimated light sources:", estimatedLights);
          }
        } catch (e) {
          console.warn("Light estimation failed, using defaults:", e);
        }
      }

      // Store refinement settings on the refinement history item for propagation
      const refineItem = decompHistory.find(h => h.stage === "refinement");
      if (refineItem) {
        const refinementSettings: RefinementStageSettings = {
          prompt: refineItem.prompt || 'Decomposed refinement layer',
          maskDataUrl: '',
        };
        refineItem.stageSettings = refinementSettings;
        setAppliedSettings((prev) => ({ ...prev, refinement: refinementSettings }));
      }

      // Store color settings on the color history item for propagation
      const colorItem = decompHistory.find(h => h.stage === "color");
      if (colorItem) {
        const colorSettings: ColorStageSettings = {
          type: 'autocomplete',
          palette: [],
        };
        colorItem.stageSettings = colorSettings;
        setAppliedSettings((prev) => ({ ...prev, color: colorSettings }));
      }

      // Store lighting settings from estimation for propagation
      if (estimatedLights && estimatedLights.length > 0) {
        setLightSources(estimatedLights);
        const lightingSettings: LightingStageSettings = { lightSources: estimatedLights };
        // Update the lighting history item with estimated settings
        const lightIdx = decompHistory.findIndex(h => h.stage === "lighting");
        if (lightIdx !== -1) {
          decompHistory[lightIdx].stageSettings = lightingSettings;
        }
        setAppliedSettings((prev) => ({
          ...prev,
          lighting: lightingSettings
        }));
      }

      // Store style settings on the mood history item for propagation
      const moodItem = decompHistory.find(h => h.stage === "mood");
      if (moodItem) {
        const styleSettings: StyleStageSettings = {
          styleId: "original",
          styleLabel: "Original Style",
          styleDescription: "Original uploaded image style"
        };
        moodItem.stageSettings = styleSettings;
        setAppliedSettings(prev => ({ ...prev, style: styleSettings }));
      }

      setHistory(decompHistory);
      setCurrentImage(decompHistory[0].url);
      setCurrentId(decompHistory[0].id);
      setCurrentPrompt("Uploaded image (decomposed)");
      // Populate thumbnail grid so the layout canvas shows the image
      const layoutItem = decompHistory.find(h => h.stage === "thumbnailing");
      if (layoutItem) {
        setThumbnails([{ id: layoutItem.id, url: layoutItem.url, viewpoint: "Decomposed layout" }]);
        setSelectedThumbnail(layoutItem.id);
      }
      setCompletedStages(["thumbnailing", "refinement", "color", "lighting", "mood"]);
      setCurrentStage("thumbnailing");
      setHasStartedProject(true);
      toast.success("Image decomposed into 5 stages!");
    } catch (error: any) {
      console.error("Decomposition error:", error);
      toast.error(error.message || "Failed to decompose image");
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleGenerateMoreThumbnails = () => {
    if (thumbnailPrompt) handleGenerateThumbnails(thumbnailPrompt);
  };

  const handleGenerate = async (prompt: string) => {
    setIsGenerating(true);
    setCurrentPrompt(prompt);
    setMaskDataUrl(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-sketch", {
        body: { prompt, aspectRatio }
      });
      if (error) throw error;
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt, timestamp: Date.now(), stage: 'thumbnailing'
      };
      setCurrentImage(data.imageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      handleCompleteStage('thumbnailing');
      setCurrentStage('refinement');
      toast.success("Sketch generated successfully!");
    } catch (error: any) {
      console.error("Error generating sketch:", error);
      toast.error(error.message || "Failed to generate sketch");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleMaskComplete = (maskUrl: string) => {
    setMaskDataUrl(maskUrl);
    setWholeImageSelected(false);
    setRightPanelTab("refine");
    if (currentStage !== 'color') {
      toast.success("Mask created! Now add refinement instructions.");
    }
  };

  // Auto-open refine tab when mask is set
  useEffect(() => {
    if (maskDataUrl) {
      setRightPanelTab("refine");
    }
  }, [maskDataUrl]);

  const compositeWithMask = (originalUrl: string, editedUrl: string, mask: string): Promise<string> => {
    return new Promise((resolve, reject) => {
      const origImg = new Image();
      origImg.crossOrigin = "anonymous";
      origImg.onload = () => {
        const w = origImg.naturalWidth;
        const h = origImg.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        // Draw original as base
        ctx.drawImage(origImg, 0, 0, w, h);

        // Load mask to read pixel data
        const maskImg = new Image();
        maskImg.onload = () => {
          const maskCanvas = document.createElement("canvas");
          maskCanvas.width = w;
          maskCanvas.height = h;
          const maskCtx = maskCanvas.getContext("2d")!;
          maskCtx.drawImage(maskImg, 0, 0, w, h);
          const maskData = maskCtx.getImageData(0, 0, w, h);

          // Load edited image
          const editedImg = new Image();
          editedImg.crossOrigin = "anonymous";
          editedImg.onload = () => {
            const editedCanvas = document.createElement("canvas");
            editedCanvas.width = w;
            editedCanvas.height = h;
            const editedCtx = editedCanvas.getContext("2d")!;
            editedCtx.drawImage(editedImg, 0, 0, w, h);
            const editedData = editedCtx.getImageData(0, 0, w, h);

            // Get original pixels
            const origData = ctx.getImageData(0, 0, w, h);

            // Alpha-aware composite: blend based on both mask weight AND edited image alpha.
            // Note: mask already comes feathered from the editor; avoid extra blur here to keep edits visible.
            let maskedPixels = 0;
            let editedAlphaPositive = 0;
            let editedAlphaNearZero = 0;
            for (let i = 0; i < maskData.data.length; i += 4) {
              const maskAlpha = maskData.data[i + 3];
              const rawBlend = 1 - maskAlpha / 255; // 0=keep original, 1=use edited

              // Ignore tiny fringe/noise from feathering.
              if (rawBlend <= 0.02) continue;
              maskedPixels++;

              // Slightly boost low blend values so additive edits remain visible after compositing.
              const normalizedBlend = Math.pow((rawBlend - 0.02) / 0.98, 0.65);

              const editedA = editedData.data[i + 3];
              const editedAlpha = editedA / 255;
              if (editedAlpha > 0.01) editedAlphaPositive++;
              else editedAlphaNearZero++;

              const finalBlend = normalizedBlend * editedAlpha;
              if (finalBlend < 0.01) continue;

              origData.data[i]     = Math.round(origData.data[i]     * (1 - finalBlend) + editedData.data[i]     * finalBlend);
              origData.data[i + 1] = Math.round(origData.data[i + 1] * (1 - finalBlend) + editedData.data[i + 1] * finalBlend);
              origData.data[i + 2] = Math.round(origData.data[i + 2] * (1 - finalBlend) + editedData.data[i + 2] * finalBlend);
              origData.data[i + 3] = 255;
            }

            console.log(`[compositeWithMask] masked=${maskedPixels}, editedAlpha>0=${editedAlphaPositive}, editedAlpha≈0=${editedAlphaNearZero}`);
            ctx.putImageData(origData, 0, 0);
            resolve(canvas.toDataURL("image/png"));
          };
          editedImg.onerror = () => reject("Failed to load edited image");
          editedImg.src = editedUrl;
        };
        maskImg.onerror = () => reject("Failed to load mask");
        maskImg.src = mask;
      };
      origImg.onerror = () => reject("Failed to load original image");
      origImg.src = originalUrl.startsWith("http") || originalUrl.startsWith("data:") ? originalUrl : `${window.location.origin}${originalUrl}`;
    });
  };

  // Analyze mask to extract robust bounding box via connected-component flood-fill.
  // Finds the largest connected region of editable (transparent) pixels and returns its tight bbox.
  const analyzeMaskRegion = (maskDataUrl: string): Promise<{ bbox: { x: number; y: number; w: number; h: number }; areaRatio: number; regionLabel: string }> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        const W = c.width;
        const H = c.height;
        const totalPixels = W * H;

        // Build binary mask: true = editable (alpha below threshold)
        const ALPHA_THRESH = 128;
        const editable = new Uint8Array(totalPixels);
        let totalEditable = 0;
        for (let i = 0; i < totalPixels; i++) {
          if (d.data[i * 4 + 3] <= ALPHA_THRESH) {
            editable[i] = 1;
            totalEditable++;
          }
        }

        if (totalEditable === 0) {
          resolve({ bbox: { x: 0, y: 0, w: 1, h: 1 }, areaRatio: 100, regionLabel: "center-center" });
          return;
        }

        // Connected-component labeling to find the largest blob
        const labels = new Int32Array(totalPixels); // 0 = unlabeled
        let nextLabel = 1;
        let bestLabel = 0;
        let bestSize = 0;
        const componentBounds: Record<number, { minX: number; minY: number; maxX: number; maxY: number; count: number }> = {};

        for (let startIdx = 0; startIdx < totalPixels; startIdx++) {
          if (editable[startIdx] !== 1 || labels[startIdx] !== 0) continue;
          const label = nextLabel++;
          const queue = [startIdx];
          labels[startIdx] = label;
          let minX = startIdx % W, maxX = minX, minY = Math.floor(startIdx / W), maxY = minY;
          let count = 0;

          while (queue.length > 0) {
            const idx = queue.pop()!;
            const x = idx % W;
            const y = Math.floor(idx / W);
            count++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;

            // 4-connected neighbors
            const neighbors = [];
            if (x > 0) neighbors.push(idx - 1);
            if (x < W - 1) neighbors.push(idx + 1);
            if (y > 0) neighbors.push(idx - W);
            if (y < H - 1) neighbors.push(idx + W);
            for (const n of neighbors) {
              if (editable[n] === 1 && labels[n] === 0) {
                labels[n] = label;
                queue.push(n);
              }
            }
          }

          componentBounds[label] = { minX, minY, maxX, maxY, count };
          if (count > bestSize) {
            bestSize = count;
            bestLabel = label;
          }
        }

        const best = componentBounds[bestLabel];
        if (!best || best.count < 10) {
          resolve({ bbox: { x: 0, y: 0, w: 1, h: 1 }, areaRatio: 100, regionLabel: "center-center" });
          return;
        }

        const areaRatio = Math.round((best.count / totalPixels) * 100);
        const bw = best.maxX - best.minX;
        const bh = best.maxY - best.minY;
        const cx = (best.minX + best.maxX) / 2 / W;
        const cy = (best.minY + best.maxY) / 2 / H;
        const vLabel = cy < 0.33 ? "top" : cy > 0.66 ? "bottom" : "center";
        const hLabel = cx < 0.33 ? "left" : cx > 0.66 ? "right" : "center";

        const result = {
          bbox: {
            x: Math.round((best.minX / W) * 100) / 100,
            y: Math.round((best.minY / H) * 100) / 100,
            w: Math.round((bw / W) * 100) / 100,
            h: Math.round((bh / H) * 100) / 100,
          },
          areaRatio,
          regionLabel: `${vLabel}-${hLabel}`,
        };
        console.log("[analyzeMaskRegion] Connected-component result:", result, "largest blob pixels:", best.count, "total editable:", totalEditable);
        resolve(result);
      };
      img.onerror = () => resolve({ bbox: { x: 0, y: 0, w: 1, h: 1 }, areaRatio: 100, regionLabel: "center-center" });
      img.src = maskDataUrl;
    });
  };

  const handleRefine = async (refinementPrompt: string) => {
    // For whole-image mode, generate a full mask on the fly
    let effectiveMask = maskDataUrl;
    if (wholeImageSelected && !effectiveMask) {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.01)';
        ctx.fillRect(0, 0, 1024, 1024);
        effectiveMask = canvas.toDataURL('image/png');
      }
    }
    if (!currentImage || !effectiveMask) {
      toast.error("Please create a mask first");
      return;
    }
    setIsRefining(true);
    try {
      // Analyze mask region for containment metadata
      const maskRegionMeta = await analyzeMaskRegion(effectiveMask);
      console.log("Mask region metadata:", maskRegionMeta);
      console.log("[handleRefine] currentImage type:", currentImage.startsWith('data:') ? 'data-url' : currentImage.slice(0, 80));
      console.log("[handleRefine] wholeImageSelected:", wholeImageSelected, "maskDataUrl set:", !!maskDataUrl);

      const opaqueImage = await opaqueComposite(currentImage);
      const { data, error } = await supabase.functions.invoke("edit-image", {
        body: { imageUrl: opaqueImage, maskUrl: effectiveMask, prompt: refinementPrompt, aspectRatio, maskRegionMeta }
      });
      if (error) throw error;
      console.log("[handleRefine] AI result URL:", data.imageUrl);

      let finalImageUrl: string;
      const additivePatternCheck = /\b(add|insert|place|put|create|draw|include|introduce|bring|spawn)\b/i;
      const isAdditive = additivePatternCheck.test(refinementPrompt);
      
      if (wholeImageSelected) {
        // For whole-image mode, use the AI result directly (no mask compositing)
        finalImageUrl = data.imageUrl;
        console.log("[handleRefine] Using AI result directly (whole image mode)");
      } else if (isAdditive) {
        // For additive edits, use the AI result directly — the API already handles mask placement.
        // Client-side compositing with feathered masks dampens new content, making additions invisible.
        finalImageUrl = data.imageUrl;
        console.log("[handleRefine] Using AI result directly for additive edit (skip client composite to preserve new object visibility)");
      } else {
        // Client-side compositing: only apply AI changes within the masked region
        finalImageUrl = await compositeWithMask(currentImage, data.imageUrl, effectiveMask);
        console.log("[handleRefine] Composited with mask, result is data-url:", finalImageUrl.startsWith('data:'));
      }

      // Compute diff between current and composited result
      const diffUrl = await computeDiff(currentImage, finalImageUrl);
      
      // Diagnostic: check if diff has any actual content
      const diffImg = new Image();
      diffImg.onload = () => {
        const c = document.createElement('canvas');
        c.width = diffImg.naturalWidth;
        c.height = diffImg.naturalHeight;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(diffImg, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        let nonTransparent = 0;
        for (let i = 3; i < d.data.length; i += 4) {
          if (d.data[i] > 10) nonTransparent++;
        }
        console.log("[handleRefine] Diff has", nonTransparent, "non-transparent pixels out of", c.width * c.height);
      };
      diffImg.src = diffUrl;

      const refinementSettings: RefinementStageSettings = { prompt: refinementPrompt, maskDataUrl: effectiveMask };
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: diffUrl, fullUrl: finalImageUrl,
        parentId: currentId, isDiff: true,
        prompt: `${currentPrompt} + ${refinementPrompt}`,
        timestamp: Date.now(), stage: 'refinement',
        stageSettings: refinementSettings
      };
      setCurrentImage(finalImageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      setMaskDataUrl(null);
      setAppliedSettings((prev) => ({
        ...prev,
        refinement: refinementSettings
      }));
      toast.success("Image refined successfully!");

      // Always auto-propagate after refinement, including masked additive edits,
      // so newly added elements are carried into downstream color/lighting stages.
      triggerAutoPropagation('refinement', finalImageUrl);
    } catch (err: any) {
      console.error("Error refining image:", err);
      toast.error(err?.message || "Failed to refine image");
    } finally {
      setIsRefining(false);
    }
  };

  const handleApplyVariation = (variationUrl: string) => {
    const newId = `img-${Date.now()}`;
    const newItem: HistoryItem = {
      id: newId, url: variationUrl, prompt: `${currentPrompt} (variation applied)`,
      timestamp: Date.now(), stage: 'refinement'
    };
    setCurrentImage(variationUrl);
    setCurrentId(newId);
    setHistory([...history, newItem]);
    setMaskDataUrl(null);
    toast.success("Variation applied!");
  };

  const handleSelectHistory = (item: HistoryItem) => {
    // If selecting a layout thumbnail while in editing phase, switch the base image
    if (item.stage === 'thumbnailing' && isEditingPhase) {
      // Remove all editing/style layers from history, keep thumbnailing items
      const newRefId = `refine-switch-${Date.now()}`;
      const newRefItem: HistoryItem = {
        id: newRefId,
        url: item.url,
        prompt: item.prompt || 'Switched layout',
        timestamp: Date.now(),
        stage: 'refinement',
      };
      setHistory(prev => [...prev.filter(h => h.stage === 'thumbnailing'), newRefItem]);
      setCurrentImage(item.url);
      setCurrentId(newRefId);
      setCurrentPrompt(item.prompt);
      setMaskDataUrl(null);
      setPropagationSelections({});
      setAppliedSettings({});
      setSelectedThumbnail(item.id.replace(/^img-/, ''));
      // Also update the color editor state
      setColorDataUrl(null);
      setChiaroscuroImage(null);
      setSelectedStyle(null);
      toast.info("Switched to new layout — editing layers reset");
      return;
    }

    // Use fullUrl (composite) if available, otherwise url
    const displayUrl = item.fullUrl || item.url;
    setCurrentImage(displayUrl);
    setCurrentId(item.id);
    setCurrentPrompt(item.prompt);
    setMaskDataUrl(null);
    setPropagationSelections({});
    toast.info("Switched to previous generation");
  };

  /**
   * Resolve which layer image to display given the current visibility map.
   * Returns the display URL or null (white canvas).
   * Order: edit layers newest-first, then viewpoint at bottom (mirrors LayerPanel).
   */
  const resolveDisplayLayer = useCallback((
    historyItems: HistoryItem[],
    vis: LayerVisibility,
    activeId?: string | null,
  ): { displayUrl: string | null; fallbackItem: HistoryItem | null } => {
    // Build ordered list matching LayerPanel: edit layers newest-first, then viewpoint
    const withImages = historyItems.filter(h => h.url);
    const editLayers = withImages.filter(h => h.stage !== 'thumbnailing').slice().reverse();
    const viewpointLayer = withImages.find(h => h.stage === 'thumbnailing');
    const ordered = [...editLayers, ...(viewpointLayer ? [viewpointLayer] : [])];

    // If active layer is visible, show it
    if (activeId) {
      const activeItem = ordered.find(h => h.id === activeId);
      if (activeItem) {
        const state = vis[activeId] || { visible: true, opacity: 100 };
        if (state.visible && state.opacity > 0) {
          return { displayUrl: activeItem.fullUrl || activeItem.url, fallbackItem: activeItem };
        }
      }
    }

    // Otherwise find topmost visible layer in panel order
    for (const item of ordered) {
      const state = vis[item.id] || { visible: true, opacity: 100 };
      if (state.visible && state.opacity > 0) {
        return { displayUrl: item.fullUrl || item.url, fallbackItem: item };
      }
    }

    // Nothing visible
    return { displayUrl: null, fallbackItem: null };
  }, []);

  /** Apply the resolved display layer to the canvas, compositing all visible layers with opacity. */
  const applyResolvedDisplay = useCallback((
    historyItems: HistoryItem[],
    vis: LayerVisibility,
    activeId?: string | null,
  ) => {
    // Build ordered layer stack (bottom→top): viewpoint first, then edit layers oldest→newest
    const withImages = historyItems.filter(h => h.url);
    const viewpointLayer = withImages.find(h => h.stage === 'thumbnailing');
    const editLayers = withImages.filter(h => h.stage !== 'thumbnailing');
    const ordered = [...(viewpointLayer ? [viewpointLayer] : []), ...editLayers];

    const compositeLayers: CompositeLayer[] = ordered.map(h => {
      const state = vis[h.id] || { visible: true, opacity: 100 };
      return {
        url: h.isDiff ? h.url : (h.fullUrl || h.url),
        visible: state.visible,
        opacity: state.opacity,
      };
    });

    const hasVisible = compositeLayers.some(l => l.visible && l.opacity > 0);

    if (!hasVisible) {
      // White canvas
      const c = document.createElement("canvas");
      c.width = 1024;
      c.height = 1024;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 1024, 1024);
      setCurrentImage(c.toDataURL("image/png"));
      return;
    }

    // If only one layer visible at full opacity, skip expensive compositing
    const visibleLayers = compositeLayers.filter(l => l.visible && l.opacity > 0);
    const visibleItems = ordered.filter(h => {
      const s = vis[h.id] || { visible: true, opacity: 100 };
      return s.visible && s.opacity > 0;
    });
    if (visibleLayers.length === 1 && visibleLayers[0].opacity === 100) {
      // Fast path: use full flattened image for the single visible layer
      setCurrentImage(visibleItems[0].fullUrl || visibleItems[0].url);
    } else {
      compositeStack(compositeLayers).then(url => setCurrentImage(url));
    }

    // If active layer is hidden, sync to topmost visible layer
    if (activeId) {
      const activeState = vis[activeId] || { visible: true, opacity: 100 };
      if (!activeState.visible || activeState.opacity === 0) {
        const { fallbackItem } = resolveDisplayLayer(historyItems, vis, activeId);
        if (fallbackItem && fallbackItem.id !== activeId) {
          setCurrentId(fallbackItem.id);
          setCurrentStage(fallbackItem.stage);
          const toolMap: Record<string, 'refine' | 'color' | 'lighting'> = {
            refinement: 'refine', color: 'color', lighting: 'lighting'
          };
          if (toolMap[fallbackItem.stage]) {
            setEditingTool(toolMap[fallbackItem.stage]);
          }
        }
      }
    }
  }, [resolveDisplayLayer]);

  const handleDeleteHistoryItem = useCallback((itemId: string) => {
    setHistory(prev => {
      const idx = prev.findIndex(h => h.id === itemId);
      if (idx === -1) return prev;
      const item = prev[idx];
      const next = prev.filter(h => h.id !== itemId);

      // If deleting the active image, fall back to another in the same lane
      if (itemId === currentId) {
        const sameLane = next.filter(h => h.stage === item.stage);
        if (sameLane.length > 0) {
          const fallback = sameLane[sameLane.length - 1];
          setCurrentImage(fallback.fullUrl || fallback.url);
          setCurrentId(fallback.id);
          setCurrentPrompt(fallback.prompt);
        }
        // If no items left in lane, keep current canvas as-is
      }

      return next;
    });
    setMaskDataUrl(null);
  }, [currentId]);

  const handleSketchComplete = (sketchUrl: string) => {
    const newId = `img-${Date.now()}`;
    // Save the last refinement prompt so propagation can re-apply it
    const lastRefinementPrompt = appliedSettings.refinement?.prompt || currentPrompt;
    const refinementSettings: RefinementStageSettings = {
      prompt: lastRefinementPrompt,
      maskDataUrl: '', // No mask for sketch edits — full image was edited
    };
    const newItem: HistoryItem = {
      id: newId, url: sketchUrl, prompt: `${currentPrompt} (edited)`,
      timestamp: Date.now(), stage: 'refinement',
      stageSettings: refinementSettings
    };
    setCurrentImage(sketchUrl);
    setCurrentId(newId);
    setHistory([...history, newItem]);
    setMaskDataUrl(null);
    setAppliedSettings((prev) => ({ ...prev, refinement: refinementSettings }));
    toast.success("Sketch edited successfully!");
    // Pass the freshly saved refinement image explicitly so downstream stages
    // re-apply onto the updated composition instead of the previous currentImage.
    triggerAutoPropagation('refinement', sketchUrl);
  };

  const handleHighRes = async () => {
    if (!currentImage) {toast.error("No image to upscale");return;}
    setIsUpscaling(true);
    try {
      const opaqueImage = await opaqueComposite(currentImage);
      const { data, error } = await supabase.functions.invoke('upscale-to-highres', {
        body: { imageUrl: opaqueImage, aspectRatio }
      });
      if (error) throw error;
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt: "High-res transformation",
        timestamp: Date.now(), stage: 'refinement'
      };
      setCurrentImage(data.imageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      setMaskDataUrl(null);
      toast.success("High-res photo created!");
    } catch (error: any) {
      console.error("Error upscaling:", error);
      toast.error(error.message || "Failed to create high-res photo");
    } finally {
      setIsUpscaling(false);
    }
  };

  const handleCleanupLines = async () => {
    if (!currentImage) {toast.error("No image to clean up");return;}
    setIsRefining(true);
    try {
      // Flush any unsaved canvas strokes and get the composite directly
      let imageToClean = currentImage;
      if (editingTool === 'color') {
        const flushed = colorEditorRef.current?.flushAutoSave?.();
        if (flushed) imageToClean = flushed;
      } else {
        const flushed = refinementStageRef.current?.flushAutoSave();
        if (flushed) imageToClean = flushed;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error("Failed to create canvas context");
      ctx.fillStyle = 'rgba(255, 255, 255, 0.01)';
      ctx.fillRect(0, 0, 1024, 1024);
      const fullMaskDataUrl = canvas.toDataURL('image/png');
      const opaqueImage = await opaqueComposite(imageToClean);
      const { data, error } = await supabase.functions.invoke("edit-image", {
        body: {
          imageUrl: opaqueImage, maskUrl: fullMaskDataUrl,
          prompt: "Clean up any rough, hand-drawn annotations or brush strokes in this image. Analyze the existing visual style (line weight, rendering technique, color palette, medium) and refine the rough additions to seamlessly match that style. If the image is a sketch, unify line weights and clean rough strokes. If the image has colored brush strokes or color annotations, ONLY refine and polish the areas that already have color applied by the user. Make those colored regions look clean and professionally rendered (smooth edges, consistent fill, proper blending with sketch lines). Do NOT add color to any objects or regions that the user did not paint over. Uncolored areas must remain exactly as they were. Preserve all shapes, details, and composition exactly. The goal is that the user's painted areas look polished while everything else stays untouched.",
          aspectRatio
        }
      });
      if (error) throw error;
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt: `${currentPrompt} (cleaned up)`,
        timestamp: Date.now(), stage: currentStage
      };
      setCurrentImage(data.imageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      toast.success("Sketch lines cleaned up!");
    } catch (error: any) {
      console.error("Error cleaning up sketch:", error);
      toast.error(error.message || "Failed to clean up sketch");
    } finally {
      setIsRefining(false);
    }
  };

  const handleAutocompleteColor = async (colorDataUrl: string, maskDataUrl: string, palette: string[], hasUserStrokes: boolean = false) => {
    if (!currentImage) {toast.error("No image available");return;}
    setIsAutocompletingColor(true);
    try {
      if (hasUserStrokes) {
        toast.info("Analyzing your color intent and autocompleting...");
      }

      // When user has strokes, send the clean base image separately so the Edits API
      // works on a clean sketch while vision analyzes the composite (with strokes) for color intent
      const body: Record<string, any> = { imageUrl: colorDataUrl, maskUrl: maskDataUrl, palette, aspectRatio, hasUserStrokes };
      if (hasUserStrokes && currentImage) {
        body.baseImageUrl = currentImage;
      }
      const { data, error } = await supabase.functions.invoke("autocomplete-colors", { body });
      if (error) throw error;
      const colorSettings: ColorStageSettings = { type: 'autocomplete', palette, colorDataUrl, maskDataUrl };
      const newId = `img-${Date.now()}`;
      const reasoning = data.promptUsed || undefined;
      if (reasoning) setLastReasoning(reasoning);

      // When user has strokes, the AI colors the entire image (no mask), so use the result directly.
      // When a manual mask was painted, composite to preserve non-masked areas.
      let finalImageUrl = data.imageUrl;
      if (maskDataUrl && !hasUserStrokes) {
        finalImageUrl = await compositeWithMask(currentImage, data.imageUrl, maskDataUrl);
      }

      // Compute diff
      const diffUrl = await computeDiff(currentImage, finalImageUrl);

      const newItem: HistoryItem = {
        id: newId, url: diffUrl, fullUrl: finalImageUrl,
        parentId: currentId, isDiff: true,
        prompt: `Color autocomplete with palette: ${palette.join(", ")}`,
        timestamp: Date.now(), stage: 'color',
        stageSettings: colorSettings, reasoning
      };
      setCurrentImage(finalImageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      // Track applied settings for propagation
      setAppliedSettings((prev) => ({
        ...prev,
        color: colorSettings
      }));
      toast.success("Colors autocompleted successfully!");
      triggerAutoPropagation('color', finalImageUrl);
    } catch (err: any) {
      console.error("Error autocompleting colors:", err);
      toast.error(err?.message || "Failed to autocomplete colors");
    } finally {
      setIsAutocompletingColor(false);
    }
  };

  const handleApplyColors = async (imageDataUrl: string, maskDataUrl: string, palette: string[]) => {
    if (!currentImage) {toast.error("No image available");return;}
    setIsAutocompletingColor(true);
    try {
      const maskFilename = `mask-${Date.now()}.png`;
      const maskBase64 = maskDataUrl.split(",")[1];
      const maskBuffer = Uint8Array.from(atob(maskBase64), (c) => c.charCodeAt(0));
      const { error: uploadError } = await supabase.storage.
      from("sketch-images").
      upload(maskFilename, maskBuffer, { contentType: "image/png" });
      if (uploadError) throw new Error("Failed to upload mask");
      const { data: { publicUrl: maskUrl } } = supabase.storage.
      from("sketch-images").
      getPublicUrl(maskFilename);
      const opaqueImage = await opaqueComposite(currentImage);
      const { data, error } = await supabase.functions.invoke("apply-colors-with-mask", {
        body: { imageUrl: opaqueImage, maskUrl, palette, aspectRatio }
      });
      if (error) throw new Error(error.message || "Failed to apply colors");
      if (!data?.imageUrl) throw new Error("No image URL returned from color application");
      if (data.promptUsed) {
        console.log("Prompt used for color application:", data.promptUsed);
      }
      const newThumb = { id: `thumb-${Date.now()}`, url: data.imageUrl };
      setColorThumbnails([...colorThumbnails, newThumb]);
      const colorSettings: ColorStageSettings = { type: 'apply-with-mask', palette, maskDataUrl: maskUrl };
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt: `Applied colors with palette: ${palette.join(", ")}`,
        timestamp: Date.now(), stage: 'color',
        stageSettings: colorSettings
      };
      setCurrentImage(data.imageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      // Track applied settings for propagation
      setAppliedSettings((prev) => ({
        ...prev,
        color: colorSettings
      }));
      toast.success("Colors applied successfully!");
      triggerAutoPropagation('color', data.imageUrl);
    } catch (err: any) {
      console.error("Error applying colors:", err);
      toast.error(err?.message || "Failed to apply colors. Please try again.");
    } finally {
      setIsAutocompletingColor(false);
    }
  };

  const handleSaveColorState = (compositeDataUrl: string, colorDiffDataUrl: string) => {
    const newThumb = { id: `thumb-${Date.now()}`, url: compositeDataUrl };
    setColorThumbnails([...colorThumbnails, newThumb]);
    const newId = `img-${Date.now()}`;
    const colorSettings: ColorStageSettings = {
      type: 'manual-save',
      palette: [...selectedPalette],
    };
    const newItem: HistoryItem = {
      id: newId, url: compositeDataUrl, prompt: "Manual color state save",
      timestamp: Date.now(), stage: 'color',
      stageSettings: colorSettings,
      colorDiffUrl: colorDiffDataUrl,
    };
    setCurrentImage(compositeDataUrl);
    setCurrentId(newId);
    setHistory([...history, newItem]);
    setAppliedSettings((prev) => ({ ...prev, color: colorSettings }));
    triggerAutoPropagation('color', compositeDataUrl);
  };

  // Auto-save: only updates the working image (no history entry)
  // In mask mode the displayCanvas is just the blue overlay — don't overwrite currentImage
  const handleAutoSave = useCallback((compositeDataUrl: string) => {
    if (editorMode === 'mask') return;
    setCurrentImage(compositeDataUrl);
  }, [editorMode]);

  const handleSaveSnapshot = useCallback(async () => {
    let imageToSave = currentImage;
    if (!imageToSave) return;
    // If in mask mode, currentImage might be the transparent overlay — use last history image
    if (editorMode === 'mask') {
      const lastItem = [...history].reverse().find(h => h.stage === currentStage);
      if (lastItem) imageToSave = lastItem.fullUrl || lastItem.url;
    }
    // Always save an opaque composite so the snapshot is never a transparent diff
    const opaqueUrl = await opaqueComposite(imageToSave);
    const newId = `img-${Date.now()}`;
    const newItem: HistoryItem = {
      id: newId, url: opaqueUrl, prompt: `Snapshot saved (${currentStage})`,
      timestamp: Date.now(), stage: currentStage
    };
    setHistory((prev) => [...prev, newItem]);
    setCurrentImage(opaqueUrl);
    setCurrentId(newId);
    toast.success("Snapshot saved to timeline");
  }, [currentImage, currentStage, editorMode, history]);

   const handleApplyStyle = async (styleId: string, styleLabel: string, styleDescription: string) => {
    // Use the topmost non-style (non-mood) layer as base input,
    // so re-applying a different medium always starts from the latest content layer.
    const topNonStyleItem = [...history].reverse().find((h) => h.stage !== 'mood');
    const baseImage = (topNonStyleItem?.fullUrl || topNonStyleItem?.url) || currentImage;
    if (!baseImage) {toast.error("No image available");return;}
    setIsApplyingStyle(true);
    try {
      const opaqueBase = await opaqueComposite(baseImage);
      const hasColorLayer = history.some((h) => h.stage === 'color');
      const colorConstraint = hasColorLayer
        ? `Preserve the EXACT same colors, color palette, and color grading — do NOT shift, desaturate, or recolor anything.`
        : `The image has NO color applied — it is black and white. You MUST keep the output strictly black and white (grayscale). Do NOT add, introduce, or hallucinate any colors whatsoever.`;
      const backgroundRule = (await hasWhiteBackground(opaqueBase))
        ? `CRITICAL BACKGROUND RULE: The image has a white background. You MUST keep it as pure clean white (#FFFFFF). Do NOT simulate paper texture, paper grain, canvas weave, parchment, or any surface material in the background. The white background must remain completely flat, untextured, and empty. Only apply the medium's surface treatment (line quality, brush texture, material appearance) to the SUBJECTS and OBJECTS in the image — never to the background.`
        : `CRITICAL BACKGROUND RULE: Keep the background's color, brightness, and content as in the input image. Do NOT lighten, whiten, remove, or replace the background.`;
      // Photo styles use the server's photo presets (detailed photographic prompt,
      // high quality). Other media use the custom prompt below.
      const isPhotoStyle = PHOTO_STYLES.includes(styleId);
      const { data, error } = await supabase.functions.invoke("apply-mood-palette", {
        body: isPhotoStyle ? { imageUrl: opaqueBase, preset: styleId, aspectRatio } : { imageUrl: opaqueBase, customPrompt: `Apply ${styleLabel} medium (${styleDescription}) to this image. ${colorConstraint} ${backgroundRule} Preserve the exact composition, layout, subjects, poses, and spatial arrangement.`, aspectRatio }
      });
      if (error) throw error;
      const styledImage = await restoreColorsAfterStyle(opaqueBase, data.imageUrl, styleId);
      const styleSettings: StyleStageSettings = { styleId, styleLabel, styleDescription };
      const newId = `img-${Date.now()}`;
      const reasoning = data.promptUsed || undefined;
      if (reasoning) setLastReasoning(reasoning);

      // Compute diff against the base image used
      const diffUrl = await computeDiff(baseImage, styledImage);

      const newItem: HistoryItem = {
        id: newId, url: diffUrl, fullUrl: styledImage,
        parentId: currentId, isDiff: true,
        prompt: `Applied ${styleLabel} style`,
        timestamp: Date.now(), stage: 'mood',
        stageSettings: styleSettings, reasoning
      };
      setCurrentImage(styledImage);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      setSelectedStyle(styleId);
      // Track applied settings for propagation
      setAppliedSettings((prev) => ({
        ...prev,
        style: { styleId, styleLabel, styleDescription }
      }));
      toast.success(`${styleLabel} style applied!`);
    } catch (error: any) {
      console.error("Error applying style:", error);
      toast.error(error.message || "Failed to apply style");
    } finally {
      setIsApplyingStyle(false);
    }
  };

  const handleConvertToChiaroscuro = async () => {
    if (!currentImage) {toast.error("No sketch available");return;}
    setIsConvertingChiaroscuro(true);
    try {
      const opaqueImage = await opaqueComposite(currentImage);
      const { data, error } = await supabase.functions.invoke("convert-to-chiaroscuro", {
        body: { imageUrl: opaqueImage, aspectRatio }
      });
      if (error) throw error;
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt: "Converted to chiaroscuro study",
        timestamp: Date.now(), stage: 'lighting'
      };
      setChiaroscuroImage(data.imageUrl);
      setCurrentImage(data.imageUrl);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      toast.success("Chiaroscuro conversion complete!");
    } catch (error: any) {
      console.error("Error converting to chiaroscuro:", error);
      toast.error(error.message || "Failed to convert to chiaroscuro");
    } finally {
      setIsConvertingChiaroscuro(false);
    }
  };

  const handleStartRegionSelect = (obj: DetectedObject) => {
    setPendingRegionObject(obj);
    setRegionSelectMode(true);
    toast.info(`Draw a rectangle around the ${obj.label}`);
  };

  const handleRegionSelected = (region: RegionSelection) => {
    setRegionSelectMode(false);
    if (!pendingRegionObject) return;
    const obj = pendingRegionObject;
    setPendingRegionObject(null);

    const regionPrompt = `Illuminate the ${obj.type} (${obj.label}) in the region from (${Math.round(region.x1 * 100)}%, ${Math.round(region.y1 * 100)}%) to (${Math.round(region.x2 * 100)}%, ${Math.round(region.y2 * 100)}%) of the image. ${obj.description}. Make this light source cast realistic illumination and shadows. Keep the same art style.`;
    handleApplyLighting(lightSources, regionPrompt);
  };

  // Restore the colors of the image sent to the model (referenceUrl) in the
  // model's output, keeping its light, shadow, and texture.
  // Returns a storage URL (or a data URL if the upload fails).
  const restoreColors = async (referenceUrl: string, outputUrl: string, prefix: string, strength = 1): Promise<string> => {
    try {
      const lockedDataUrl = await lockColors(referenceUrl, outputUrl, strength);
      const blob = await (await fetch(lockedDataUrl)).blob();
      const filename = `${prefix}-colorlock-${Date.now()}-${crypto.randomUUID()}.png`;
      const { error: uploadError } = await supabase.storage
        .from("sketch-images")
        .upload(filename, blob, { contentType: "image/png", cacheControl: "3600" });
      if (uploadError) return lockedDataUrl;
      return supabase.storage.from("sketch-images").getPublicUrl(filename).data.publicUrl;
    } catch (err) {
      console.warn("Color lock failed, keeping the model's colors:", err);
      return outputUrl;
    }
  };
  const restoreColorsAfterLighting = (referenceUrl: string, litUrl: string) =>
    preserveLightingColors ? restoreColors(referenceUrl, litUrl, "lighting") : Promise.resolve(litUrl);
  // Photo styles get a half-strength lock: the full lock pulls the illustration's
  // flat colors back in, which makes the result look less like a photograph.
  const PHOTO_STYLES = ["photoreal", "editorial-photo"];
  const restoreColorsAfterStyle = (referenceUrl: string, styledUrl: string, styleId?: string) =>
    preserveStyleColors
      ? restoreColors(referenceUrl, styledUrl, "style", PHOTO_STYLES.includes(styleId ?? "") ? 0.5 : 1)
      : Promise.resolve(styledUrl);

  const handleApplyLighting = async (lightSources: any[], customPrompt?: string) => {
    if (!currentImage) {toast.error("No image available");return;}
    setIsApplyingLighting(true);
    try {
      // Bake brightness/contrast into image using Canvas before sending to AI
      let processedImage = currentImage;
      const exposure = lightSources[0]?.exposure ?? 0;
      if (exposure !== 0) {
        processedImage = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) { reject(new Error('Canvas context failed')); return; }
            ctx.filter = `brightness(${1 + exposure / 80}) contrast(${1 + exposure / 200})`;
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          };
          img.onerror = () => reject(new Error('Failed to load image for exposure'));
          img.src = processedImage!;
        });
      }
      toast.info(customPrompt ? "Applying custom lighting..." : `Applying ${lightSources.length} light source${lightSources.length > 1 ? 's' : ''}...`);
      const opaqueProcessed = await opaqueComposite(processedImage);
      const { data, error } = await supabase.functions.invoke("apply-lighting", {
        body: { imageUrl: opaqueProcessed, lightSources, aspectRatio, customPrompt }
      });
      if (error) throw error;
      processedImage = await restoreColorsAfterLighting(opaqueProcessed, data.imageUrl);

      // Compute diff against original current image
      const diffUrl = await computeDiff(currentImage, processedImage);

      const lightSettings: LightingStageSettings = { lightSources: [...lightSources] };
      const newId = `img-${Date.now()}`;
      const reasoning = data.promptUsed || undefined;
      if (reasoning) setLastReasoning(reasoning);
      const newItem: HistoryItem = {
        id: newId, url: diffUrl, fullUrl: processedImage,
        parentId: currentId, isDiff: true,
        prompt: `Applied ${lightSources.length} light source${lightSources.length > 1 ? 's' : ''}`,
        timestamp: Date.now(), stage: 'lighting',
        stageSettings: lightSettings, reasoning
      };
      setCurrentImage(processedImage);
      setCurrentId(newId);
      setHistory([...history, newItem]);
      setLightingSettings(lightSources);
      // Track applied settings for propagation
      setAppliedSettings((prev) => ({
        ...prev,
        lighting: { lightSources: [...lightSources] }
      }));
      toast.success(`Successfully applied ${lightSources.length} light source${lightSources.length > 1 ? 's' : ''}!`);
      triggerAutoPropagation('lighting', processedImage);
    } catch (err: any) {
      console.error("Error applying lighting:", err);
      toast.error(err?.message || "Failed to apply lighting");
    } finally {
      setIsApplyingLighting(false);
    }
  };

  // Downstream propagation: reference-based sequential re-application
  // Sends the current working image through each downstream stage in order,
  // using the previous stage result as a visual reference ("make it look like this").
  const handlePropagateDownstream = async (pickedSettings?: AppliedStageSettings, fromStage?: WorkflowStage, referenceUrls?: Record<string, string>, overrideImage?: string) => {
    const baseImage = overrideImage || currentImage;
    if (!baseImage) return;
    setIsPropagating(true);
    const settings = pickedSettings || effectiveSettings;
    const originStage = fromStage || currentStage;
    const stagesToReapply = getAppliedDownstreamStages(originStage, settings);
    const newVersion = versionCounter + 1;
    setVersionCounter(newVersion);

    console.log("[Propagation] Reference-based. originStage:", originStage, "stagesToReapply:", stagesToReapply);

    if (stagesToReapply.length === 0) {
      toast.warning("No downstream stages have saved settings to re-apply.");
      setIsPropagating(false);
      return;
    }

    const stageNames = stagesToReapply.map(s => {
      const labels: Record<string, string> = { refinement: 'Refine', color: 'Color', lighting: 'Lighting', mood: 'Style' };
      return labels[s] || s;
    });
    toast.info(`Propagating changes → ${stageNames.join(' → ')}`);

    let workingImage = baseImage.startsWith('http') || baseImage.startsWith('data:') ? baseImage : `${window.location.origin}${baseImage}`;

    try {
      for (const stage of stagesToReapply) {
        if (stage === 'refinement' && settings.refinement) {
          toast.info("🖌 Refine: using previous refinement as reference to re-apply edits on updated composition");
          const { prompt } = settings.refinement;
          const refinedItem = [...history].reverse().find((h) => h.stage === 'refinement');
          const rawRefinedRef = referenceUrls?.refinement || (refinedItem?.fullUrl || refinedItem?.url);
          const originalRefinedImage = rawRefinedRef ? await toDataUrl(rawRefinedRef) : undefined;
          console.log("[Propagation] Refinement: sending workingImage + reference");
          const { data, error } = await supabase.functions.invoke("edit-image", {
            body: {
              imageUrl: workingImage,
              prompt,
              aspectRatio,
              referenceImageUrl: originalRefinedImage
            }
          });
          if (error) throw error;
          workingImage = data.imageUrl;
          const newItem: HistoryItem = {
            id: `img-${Date.now()}-refine`,
            url: workingImage,
            prompt: `Re-applied refinement (v${newVersion})`,
            timestamp: Date.now(),
            stage: 'refinement',
            version: newVersion,
            stageSettings: settings.refinement
          };
          setCurrentImage(workingImage);
          setCurrentId(newItem.id);
          setCurrentStage('refinement');
          setHistory((prev) => [...prev, newItem]);
        }

        if (stage === 'color' && settings.color) {
          // Toast will be shown below based on strategy
          const colorSettings = settings.color;
          
          // Find previous color result to use as visual reference for faithful color reproduction
          const colorItem = [...history].reverse().find((h) => h.stage === 'color');
          const rawColorRef = referenceUrls?.color || (colorItem?.fullUrl || colorItem?.url);
          const originalColorImage = rawColorRef ? await toDataUrl(rawColorRef) : undefined;

          // Reuse only explicit saved mask coverage (if present).
          // Do NOT infer masks from diff layers; diff alpha semantics are not compatible with mask semantics.
          const rawPropagationMask = colorSettings.maskDataUrl;
          const propagationMask = rawPropagationMask ? await toDataUrl(rawPropagationMask) : undefined;

          const colorInputImage = workingImage;

          if (originalColorImage) {
            const paletteDesc = colorSettings.palette?.length ? ` + ${colorSettings.palette.length}-color palette` : '';
            const maskDesc = propagationMask ? ' (masked region only)' : '';
            toast.info(`🎨 Color: matching colors from previous color layer onto new composition${paletteDesc}${maskDesc}`);
            // Reference-based: replicate colors from previous result while preserving new composition
            const { data: colorData, error: colorError } = await supabase.functions.invoke("autocomplete-colors", {
              body: {
                imageUrl: colorInputImage,
                referenceImageUrl: originalColorImage,
                maskUrl: propagationMask,
                palette: colorSettings.palette && colorSettings.palette.length > 0 ? colorSettings.palette : [],
                aspectRatio
              }
            });
            if (colorError) throw colorError;
            const propagatedColor = colorData.imageUrl;
            workingImage = propagationMask
              ? await compositeWithMask(colorInputImage, propagatedColor, propagationMask)
              : propagatedColor;
          } else {
            // No previous color image — fall back to palette-based coloring
            const paletteFallbackDesc = colorSettings.palette?.length ? `using ${colorSettings.palette.length}-color palette` : 'using AI-chosen colors';
            toast.info(`🎨 Color: no previous color layer found — ${paletteFallbackDesc}`);
            console.log("[Propagation] Color: no reference available, using palette-based coloring");
            const { data: colorData, error: colorError } = await supabase.functions.invoke("autocomplete-colors", {
              body: {
                imageUrl: colorInputImage,
                palette: colorSettings.palette?.length ? colorSettings.palette : [],
                maskUrl: propagationMask,
                aspectRatio
              }
            });
            if (colorError) throw colorError;
            const propagatedColor = colorData.imageUrl;
            workingImage = propagationMask
              ? await compositeWithMask(colorInputImage, propagatedColor, propagationMask)
              : propagatedColor;
          }

          const newItem: HistoryItem = {
            id: `img-${Date.now()}-color`,
            url: workingImage,
            prompt: `Re-applied color (v${newVersion})`,
            timestamp: Date.now(),
            stage: 'color',
            version: newVersion,
            stageSettings: colorSettings
          };
          setCurrentImage(workingImage);
          setCurrentId(newItem.id);
          setCurrentStage('color');
          setHistory((prev) => [...prev, newItem]);
        }

        if (stage === 'lighting' && settings.lighting) {
          // During propagation, pass the previous lighting result as a reference
          const lightItem = [...history].reverse().find((h) => h.stage === 'lighting');
          const rawLightRef = referenceUrls?.lighting || (lightItem?.fullUrl || lightItem?.url);
          const originalLitImage = rawLightRef ? await toDataUrl(rawLightRef) : undefined;
          const lightCount = settings.lighting.lightSources?.length || 0;
          const refDesc = originalLitImage ? 'matching shadows & direction from previous lighting layer' : 'applying light sources from scratch';
          toast.info(`💡 Lighting: ${refDesc} (${lightCount} light source${lightCount !== 1 ? 's' : ''})`);
          const lightingInputImage = workingImage;
          const { data, error } = await supabase.functions.invoke("apply-lighting", {
            body: {
              imageUrl: workingImage,
              lightSources: settings.lighting.lightSources,
              aspectRatio,
              referenceImageUrl: originalLitImage
            }
          });
          if (error) throw error;
          workingImage = await restoreColorsAfterLighting(lightingInputImage, data.imageUrl);

          const newItem: HistoryItem = {
            id: `img-${Date.now()}-lighting`,
            url: workingImage,
            prompt: `Re-applied lighting (v${newVersion})`,
            timestamp: Date.now(),
            stage: 'lighting',
            version: newVersion,
            stageSettings: settings.lighting
          };
          setCurrentImage(workingImage);
          setCurrentId(newItem.id);
          setCurrentStage('lighting');
          setHistory((prev) => [...prev, newItem]);
        }

        if (stage === 'mood' && settings.style) {
          const { styleLabel, styleDescription } = settings.style;
          const styleItem = [...history].reverse().find((h) => h.stage === 'mood');
          const rawStyleRef = referenceUrls?.mood || (styleItem?.fullUrl || styleItem?.url);
          const originalStyledImage = rawStyleRef ? await toDataUrl(rawStyleRef) : undefined;
          const refStyleDesc = originalStyledImage 
            ? `matching aesthetic from previous style layer ("${styleLabel}")`
            : `applying "${styleLabel}" style from text description`;
          toast.info(`✨ Style: ${refStyleDesc}`);
          const styleInputImage = workingImage;

          if (originalStyledImage) {
            const { data, error } = await supabase.functions.invoke("apply-mood-palette", {
              body: {
                imageUrl: workingImage,
                referenceImageUrl: originalStyledImage,
                aspectRatio
              }
            });
            if (error) throw error;
            workingImage = data.imageUrl;
          } else {
            // No previous styled image — fall back to text prompt
            const { data, error } = await supabase.functions.invoke("apply-mood-palette", {
              body: PHOTO_STYLES.includes(settings.style.styleId)
                ? { imageUrl: workingImage, preset: settings.style.styleId, aspectRatio }
                : {
                    imageUrl: workingImage,
                    customPrompt: `Transform this image into ${styleLabel} style: ${styleDescription}`,
                    aspectRatio
                  }
            });
            if (error) throw error;
            workingImage = data.imageUrl;
          }
          workingImage = await restoreColorsAfterStyle(styleInputImage, workingImage, settings.style.styleId);

          const newItem: HistoryItem = {
            id: `img-${Date.now()}-style`,
            url: workingImage,
            prompt: `Re-applied ${styleLabel} style (v${newVersion})`,
            timestamp: Date.now(),
            stage: 'mood',
            version: newVersion,
            stageSettings: settings.style
          };
          setCurrentImage(workingImage);
          setCurrentId(newItem.id);
          setCurrentStage('mood');
          setHistory((prev) => [...prev, newItem]);
        }
      }

      toast.success(`All ${stagesToReapply.length} downstream stage(s) re-applied!`);
    } catch (error: any) {
      console.error("Error propagating downstream:", error);
      toast.error(error.message || "Failed to propagate downstream changes");
    } finally {
      setIsPropagating(false);
    }
  };

  const handlePropagate = () => {
    // Build selections: use user picks, or default to latest item per downstream stage
    const resolvedSelections: Record<WorkflowStage, HistoryItem> = {} as any;
    const STAGE_ORDER: WorkflowStage[] = ['thumbnailing', 'refinement', 'color', 'lighting', 'mood'];

    for (const stage of allDownstream) {
      const pickedId = propagationSelections[stage];
      if (pickedId) {
        const item = history.find((h) => h.id === pickedId);
        if (item) { resolvedSelections[stage] = item; continue; }
      }
      // Default to latest item for this stage
      const items = history.filter((h) => h.stage === stage);
      if (items.length > 0) {
        resolvedSelections[stage] = items[items.length - 1];
      }
    }

    // Build pickedSettings from effectiveSettings, overridden by selected items
    // If a history item exists for a stage but has no stageSettings snapshot,
    // create a minimal fallback so getAppliedDownstreamStages includes it
    const pickedSettings: AppliedStageSettings = { ...effectiveSettings };
    for (const [stage, item] of Object.entries(resolvedSelections)) {
      if (item.stageSettings) {
        if (stage === 'refinement') pickedSettings.refinement = item.stageSettings as RefinementStageSettings;
        else if (stage === 'color') pickedSettings.color = item.stageSettings as ColorStageSettings;
        else if (stage === 'lighting') pickedSettings.lighting = item.stageSettings as LightingStageSettings;
        else if (stage === 'mood') pickedSettings.style = item.stageSettings as StyleStageSettings;
      } else {
        // Fallback: create minimal settings so propagation doesn't skip this stage
        if (stage === 'refinement' && !pickedSettings.refinement) {
          pickedSettings.refinement = { prompt: item.prompt || 'Refine the image', maskDataUrl: '' };
        } else if (stage === 'color' && !pickedSettings.color) {
          pickedSettings.color = { type: 'autocomplete', palette: [] };
        } else if (stage === 'lighting' && !pickedSettings.lighting) {
          pickedSettings.lighting = { lightSources: [] };
        } else if (stage === 'mood' && !pickedSettings.style) {
          pickedSettings.style = { styleId: 'unknown', styleLabel: item.prompt || 'Style', styleDescription: item.prompt || '' };
        }
      }
    }

    // Determine origin stage
    const selectedStages = Object.keys(resolvedSelections) as WorkflowStage[];
    const earliestIdx = Math.min(...selectedStages.map(s => STAGE_ORDER.indexOf(s)));
    const originStage = earliestIdx > 0 ? STAGE_ORDER[earliestIdx - 1] : 'thumbnailing';

    const selectedReferenceUrls: Record<string, string> = {};
    for (const [stage, item] of Object.entries(resolvedSelections)) {
      const stageReference = item.fullUrl || item.url;
      if (stageReference) selectedReferenceUrls[stage] = stageReference;
    }

    setPropagationSelections({});
    handlePropagateDownstream(pickedSettings, originStage, selectedReferenceUrls);
  };

  const handlePropagationSelectionToggle = (stage: string, itemId: string) => {
    setPropagationSelections((prev) => {
      if (prev[stage] === itemId) {
        const next = { ...prev };
        delete next[stage];
        return next;
      }
      return { ...prev, [stage]: itemId };
    });
  };

  const handleGenerateColorPalettes = async () => {
    if (!currentImage) return;
    setIsGeneratingColorPalettes(true);
    try {
      const absoluteImageUrl = currentImage.startsWith('http') || currentImage.startsWith('data:') ? currentImage : `${window.location.origin}${currentImage}`;
      const { data, error } = await supabase.functions.invoke("suggest-moods", {
        body: { imageUrl: absoluteImageUrl, originalPrompt: thumbnailPrompt }
      });
      if (error) throw error;
      if (data?.moods) {
        setAiColorPalettes(data.moods);
        toast.success("Generated AI color palette suggestions!");
      }
    } catch (error: any) {
      console.error("Error generating color palettes:", error);
      toast.error(error.message || "Failed to generate color palette suggestions");
    } finally {
      setIsGeneratingColorPalettes(false);
    }
  };

  const handleGenerateComposite = async () => {
    if (!selectedExportImages.thumbnailing || !selectedExportImages.refinement ||
    !selectedExportImages.color || !selectedExportImages.lighting) {
      toast.error("Please select an image from each stage");
      return;
    }
    setIsGeneratingComposite(true);
    try {
      const { data, error } = await supabase.functions.invoke('combine-stylistic-explorations', {
        body: {
          thumbnailUrl: selectedExportImages.thumbnailing.url,
          refinementUrl: selectedExportImages.refinement.url,
          colorUrl: selectedExportImages.color.url,
          lightingUrl: selectedExportImages.lighting.url,
          aspectRatio,
          originalPrompt: thumbnailPrompt
        }
      });
      if (error) throw error;
      setFinalComposite(data.imageUrl);
      const newId = `img-${Date.now()}`;
      const newItem: HistoryItem = {
        id: newId, url: data.imageUrl, prompt: "High-res composite from all stages",
        timestamp: Date.now(), stage: 'export'
      };
      setCurrentId(newId);
      setHistory([...history, newItem]);
      toast.success("High-res composite generated!");
    } catch (error: any) {
      console.error("Error generating composite:", error);
      toast.error(error.message || "Failed to generate composite");
    } finally {
      setIsGeneratingComposite(false);
    }
  };

  const autoSelectLatestImages = () => {
    const stages: WorkflowStage[] = ['thumbnailing', 'refinement', 'color', 'lighting'];
    const newSelections: any = {};
    stages.forEach((stage) => {
      const stageImages = history.filter((item) => item.stage === stage);
      if (stageImages.length > 0) {
        const latest = stageImages.reduce((prev, current) =>
        current.timestamp > prev.timestamp ? current : prev
        );
        newSelections[stage] = latest;
      } else {
        newSelections[stage] = null;
      }
    });
    setSelectedExportImages(newSelections);
  };

  const handleApplyAIPalette = (colors: string[]) => {
    setSelectedPalette(colors);
    setSelectedColor(colors[0]);
  };

  const [vibeGenerating, setVibeGenerating] = useState(false);

  const handleGenerateFromVibe = async (vibe: string) => {
    setVibeGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke('generate-palette-from-vibe', {
        body: { vibe },
      });
      if (error) throw error;
      if (data && data.colors) {
        setAiColorPalettes(prev => [data, ...prev]);
        setSelectedAIPalette(data.id);
        toast.success(`Generated "${data.label}" palette!`);
      }
    } catch (err) {
      console.error("Vibe palette error:", err);
      toast.error("Failed to generate palette from description");
    } finally {
      setVibeGenerating(false);
    }
  };

  // Refine panel content for right sidebar
  const refinePanelContent =
  <div className="flex flex-col h-full">
      <div className="flex-1 overflow-auto">
        <RefinementBar
        onRefine={handleRefine}
        onApplyVariation={handleApplyVariation}
        isRefining={isRefining}
        hasMask={wholeImageSelected || !!maskDataUrl}
        imageUrl={currentImage || ""}
        maskUrl={maskDataUrl || ""}
        originalPrompt={currentPrompt}
        onRegionModeChange={(mode) => {
          setWholeImageSelected(mode === "whole");
          if (mode === "whole") {
            setMaskDataUrl(null);
          } else {
            // Switch to mask tool when "Mask a region" is selected
            setEditorMode("mask");
            setCurrentTool("brush");
          }
        }} />

      </div>
      {editingTool === 'refine'

        }
    </div>;


  // Color panel content for right sidebar
  const colorPanelContent =
  <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto overflow-x-hidden space-y-4">
        <div>
          <h4 className="text-xs font-semibold mb-2 text-muted-foreground uppercase">Custom Palette</h4>
          <ColorPaletteSelector
          selectedPalette={selectedPalette}
          onPaletteChange={setSelectedPalette}
          selectedColor={selectedColor}
          onColorChange={setSelectedColor} />

        </div>
        <div className="border-t border-border pt-4">
          <AIColorPaletteSelector
          aiSuggestedPalettes={aiColorPalettes}
          isGenerating={isGeneratingColorPalettes}
          selectedPalette={selectedAIPalette}
          onSelectPalette={setSelectedAIPalette}
          onApplyPalette={handleApplyAIPalette}
          onGenerateFromVibe={handleGenerateFromVibe}
          vibeGenerating={vibeGenerating} />

        </div>

        {/* Color actions */}
        {editingTool === 'color' &&
      <div className="border-t border-border pt-4 space-y-2">
            <h4 className="text-xs font-semibold mb-2 text-muted-foreground uppercase">Actions</h4>
            <Button
          onClick={() => colorEditorRef.current?.autocomplete()}
          disabled={isAutocompletingColor}
          size="sm"
          className="w-full">

              Autocomplete Colors
            </Button>
          </div>
      }
      </div>
    </div>;


  // Lighting panel content for right sidebar
  const lightingPanelContent =
  <LightingControls
    lightSources={lightSources}
    activeLightId={activeLightId}
    onLightSourcesChange={setLightSources}
    onActiveLightChange={setActiveLightId}
    onApply={handleApplyLighting}
    isApplying={isApplyingLighting}
    preserveColors={preserveLightingColors}
    onPreserveColorsChange={setPreserveLightingColors}
    currentImage={currentImage}
    onStartRegionSelect={handleStartRegionSelect} />;



  // Style panel content for right sidebar
  const stylePanelContent =
  <StyleSelector
    selectedStyle={selectedStyle}
    onApplyStyle={handleApplyStyle}
    isApplying={isApplyingStyle}
    preserveColors={preserveStyleColors}
    onPreserveColorsChange={setPreserveStyleColors} />;

  // Layer panel content for right sidebar — one row per history item
  const layerStageLabels: Record<string, string> = {
    thumbnailing: "Layout",
    refinement: "Refinement",
    color: "Color",
    lighting: "Lighting",
    mood: "Style",
    export: "Compose",
  };

  // Only surface latest item per stage for the layer panel
  const getLatestPerStage = (items: HistoryItem[]) => {
    const latest: Record<string, HistoryItem> = {};
    for (const h of items) {
      if (h.url) latest[h.stage] = h;
    }
    return Object.values(latest);
  };

  const layerPanelLayers = getLatestPerStage(history)
    .map(h => ({
      id: h.id,
      stage: h.stage,
      label: layerStageLabels[h.stage] || h.stage,
      thumbnailUrl: h.fullUrl || h.url,
      description: h.prompt,
    }));

  // Compute preview URL: topmost layer above the active stage
  const layerPreviewUrl = useMemo(() => {
    if (!currentStage || currentStage === 'thumbnailing' || currentStage === 'export') return undefined;
    const stageOrder: WorkflowStage[] = ['mood', 'lighting', 'color', 'refinement'];
    const activeIdx = stageOrder.indexOf(currentStage);
    if (activeIdx <= 0) return undefined; // already at topmost or not found
    for (let i = 0; i < activeIdx; i++) {
      const item = [...history].reverse().find(h => h.stage === stageOrder[i] && (h.fullUrl || h.url));
      if (item) return item.fullUrl || item.url;
    }
    return undefined;
  }, [history, currentStage]);

  const layerPanelContent = (
    <LayerPanel
      conceptPrompt={thumbnailPrompt}
      layers={layerPanelLayers}
      visibility={layerVisibility}
      activeLayerId={currentId || undefined}
      activeStage={currentStage}
      previewImageUrl={layerPreviewUrl}
      overlayOpacity={referenceOverlayOpacity}
      onPreviewHover={(hovering) => setReferenceOverlayOpacity(hovering ? 100 : 0)}
      onVisibilityChange={(id, state) => {
        setLayerVisibility(prev => {
          const next = { ...prev, [id]: state };
          setTimeout(() => applyResolvedDisplay(history, next, currentId), 0);
          return next;
        });
      }}
      onLayerSelect={(id, stage) => {
        const item = history.find(h => h.id === id);
        if (item) {
          const currentState = layerVisibility[id] || { visible: true, opacity: 100 };
          if (!currentState.visible) {
            setLayerVisibility(prev => ({ ...prev, [id]: { ...currentState, visible: true } }));
          }
          handleSelectHistory(item);
          const toolMap: Record<string, 'refine' | 'color' | 'lighting'> = {
            refinement: 'refine', color: 'color', lighting: 'lighting'
          };
          const tabMap: Record<string, RightPanelTab> = {
            refinement: 'refine', color: 'color', lighting: 'lighting', mood: 'style'
          };
          if (toolMap[stage]) {
            setEditingTool(toolMap[stage]);
          }
          setCurrentStage(stage);
          if (tabMap[stage]) {
            setRightPanelTab(tabMap[stage]);
          }
        }
      }}
      onDeleteLayer={handleDeleteHistoryItem}
    />
  );

  const hasImage = !!currentImage;

  if (!hasStartedProject) {
    return (
      <StartPage
        thumbnails={thumbnails}
        selectedThumbnail={selectedThumbnail}
        onGenerate={handleGenerateThumbnails}
        onSelectThumbnail={handleStartPageSelect}
        onGenerateMore={handleGenerateMoreThumbnails}
        isGenerating={isGenerating}
        aspectRatio={aspectRatio}
        onAspectRatioChange={setAspectRatio}
        onSelectExample={handleSelectExample}
        initialPrompt={thumbnailPrompt}
        onUploadImage={handleDecomposeImage}
        isDecomposing={isDecomposing}
        layoutMode={layoutMode}
        onLayoutModeChange={setLayoutMode}
      />);
  }

  return (
    <div className="h-screen overflow-hidden bg-background flex flex-col w-full">
      {/* Example banner */}
      {isViewingExample && (
        <div className="bg-primary/10 border-b border-primary/20 flex items-center justify-center gap-3 px-4 py-1.5 shrink-0">
          <span className="text-xs text-foreground/70">Viewing example workflow</span>
          <Button variant="outline" size="sm" className="h-6 px-3 text-xs" onClick={handleExitExample}>
            Start Your Own
          </Button>
        </div>
      )}
      {/* Top bar with app name */}
      <div className="h-10 bg-card border-b border-border flex items-center px-4 shrink-0">
        <button onClick={() => window.location.reload()} className="text-lg font-bold tracking-wide text-foreground hover:text-primary transition-colors lowercase">creo</button>
      </div>

      {/* Main content area */}
      <div className="flex-1 flex min-h-0">
        {/* Left toolbar - always visible */}
        <LeftToolbar
          mode={editorMode}
          tool={currentTool}
          brushSize={brushSize}
          onModeChange={(mode) => {
            // Flush pending brush strokes before switching modes
            if (editorMode === 'sketch' && mode !== 'sketch') {
              refinementStageRef.current?.flushAutoSave();
            }
            setEditorMode(mode);
            if (mode === 'sketch') {
              setWholeImageSelected(false);
              setMaskDataUrl(null);
            }
          }}
          onToolChange={setCurrentTool}
          onBrushSizeChange={setBrushSize}
          onCleanup={handleCleanupLines}
          isRefining={isRefining}
          disabled={!hasImage}
          drawingEnabled={isEditingPhase}
          layersContent={layerPanelContent}
          layersOpen={layersOpen}
          onLayersToggle={() => setLayersOpen(o => !o)} />


        {/* Center content */}
        <div className="flex-1 min-w-0 overflow-hidden relative">
          {/* Floating undo button — rendered after canvas stages so it's on top */}
          {lastReasoning && (
            <ReasoningBadge reasoning={lastReasoning} key={lastReasoning} />
          )}
          {currentStage === 'thumbnailing' &&
          <ThumbnailStage
            thumbnails={thumbnails}
            selectedThumbnail={selectedThumbnail}
            onGenerate={handleGenerateThumbnails}
            onSelectThumbnail={handleSelectThumbnail}
            onGenerateMore={handleGenerateMoreThumbnails}
            onNext={() => {
              handleCompleteStage('thumbnailing');
              setCurrentStage('refinement');
            }}
            isGenerating={isGenerating}
            aspectRatio={aspectRatio}
            onAspectRatioChange={setAspectRatio} />

          }

          {isEditingPhase && editingTool === 'refine' &&
          <RefinementStage
            ref={refinementStageRef}
            currentImage={currentImage}
            maskDataUrl={maskDataUrl}
            originalPrompt={currentPrompt}
            isRefining={isRefining}
            isUpscaling={isUpscaling}
            overlayImageUrl={overlayForRefine}
            overlayOpacity={referenceOverlayOpacity / 100}
            mode={editorMode}
            tool={currentTool}
            brushSize={brushSize}
            wholeImageSelected={wholeImageSelected}
            onModeChange={(mode) => {
              setEditorMode(mode);
              if (mode === 'sketch') {
                setWholeImageSelected(false);
                setMaskDataUrl(null);
              }
            }}
            onToolChange={setCurrentTool}
            onMaskComplete={handleMaskComplete}
            onRefine={handleRefine}
            onApplyVariation={handleApplyVariation}
            onSketchComplete={handleSketchComplete}
            onAutoSave={handleAutoSave}
            onHighRes={handleHighRes}
            onCleanupLines={handleCleanupLines}
            onSave={handleSaveSnapshot}
            onCanUndoChange={setCanUndoInEditor}
            onCanRedoChange={setCanRedoInEditor}
            onNext={() => {
              handleCompleteStage('refinement');
              handleStageChange('color');
            }} />
          }

          {isEditingPhase && editingTool === 'color' &&
          <ColorStage
            ref={colorEditorRef}
            currentImage={currentImage}
            mode={editorMode}
            tool={currentTool}
            brushSize={brushSize}
            overlayImageUrl={overlayForColor}
            overlayOpacity={referenceOverlayOpacity / 100}
            onToolChange={setCurrentTool}
            onMaskComplete={handleMaskComplete}
            onColorComplete={setColorDataUrl}
            onAutocomplete={handleAutocompleteColor}
            onApplyColors={handleApplyColors}
            onSaveState={handleSaveColorState}
            onAutoSave={handleAutoSave}
            initialColorLayer={currentId ? (() => {
              const item = history.find(h => h.id === currentId);
              if (!item) return undefined;
              // Guard: only restore color layer if active layer is visible
              const activeVis = layerVisibility[currentId] || { visible: true, opacity: 100 };
              if (!activeVis.visible) return undefined;
              return item.colorDiffUrl || (item.isDiff && item.stage === 'color' ? item.url : undefined);
            })() : undefined}
            isProcessing={isAutocompletingColor}
            selectedPalette={selectedPalette}
            selectedColor={selectedColor}
            onColorChange={setSelectedColor}
            onCanUndoChange={setCanUndoInEditor}
            onCanRedoChange={setCanRedoInEditor}
            onSave={() => colorEditorRef.current?.saveState?.()} />
          }

          {isEditingPhase && editingTool === 'lighting' &&
          <LightingStage
            currentImage={currentImage}
            lightSources={lightSources}
            activeLightId={activeLightId}
            onLightSourcesChange={setLightSources}
            onActiveLightChange={setActiveLightId}
            isApplying={isApplyingLighting}
            onSave={handleSaveSnapshot}
            regionSelectMode={regionSelectMode}
            onRegionSelected={handleRegionSelected} />
          }

          {currentStage === 'mood' &&
          <StyleStage currentImage={currentImage} isApplying={isApplyingStyle} onSave={handleSaveSnapshot} />
          }

          {currentStage === 'export' &&
          <ExportStage
            history={history}
            selectedImages={selectedExportImages}
            onSelectImage={(stage, item) => {
              setSelectedExportImages((prev) => ({ ...prev, [stage]: item }));
            }}
            onGenerateComposite={handleGenerateComposite}
            isGenerating={isGeneratingComposite}
            finalComposite={finalComposite}
            onContinueEditing={(stage) => {
              handleStageChange(stage);
              if (stage === 'export') autoSelectLatestImages();
            }} />

          }

          {/* Floating undo/redo buttons — on top of canvas stages */}
          {hasImage && (
            <div className="absolute top-3 left-[max(0.75rem,calc(50%-24rem+0.5rem))] z-50 pointer-events-auto flex gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="w-8 h-8 shadow-md bg-card/80 backdrop-blur-sm hover:bg-card"
                    disabled={!canUndoInEditor}
                    onClick={() => {
                      if (editingTool === 'color') {
                        colorEditorRef.current?.undo();
                      } else {
                        refinementStageRef.current?.undo();
                      }
                    }}
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">Undo (⌘Z)</p>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="w-8 h-8 shadow-md bg-card/80 backdrop-blur-sm hover:bg-card"
                    disabled={!canRedoInEditor}
                    onClick={() => {
                      if (editingTool === 'color') {
                        colorEditorRef.current?.redo();
                      } else {
                        refinementStageRef.current?.redo();
                      }
                    }}
                  >
                    <Redo2 className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">Redo (⌘⇧Z)</p>
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {/* Right panel */}
        <RightPanel
          activeTab={rightPanelTab}
          onTabChange={(tab) => {
            setRightPanelTab(tab);
            // Editing tools: switch tool without full stage transition
            if (tab === 'refine') switchEditingTool('refine');
            else if (tab === 'color') switchEditingTool('color');
            else if (tab === 'lighting') switchEditingTool('lighting');
            else if (tab === 'style' && currentStage !== 'mood') { handleStageChange('mood'); selectTopLayerForStage('mood'); }
          }}
          refineContent={refinePanelContent}
          colorContent={colorPanelContent}
          lightingContent={lightingPanelContent}
          styleContent={stylePanelContent}
          />

      </div>

      {/* Bottom timeline – hidden for now, kept for future use */}
      {false && (
        <BottomTimeline
          history={history}
          currentStage={currentStage}
          currentId={currentId}
          onSelectImage={handleSelectHistory}
          onStageChange={handleStageChange}
          canPropagate={canPropagate}
          isPropagating={isPropagating}
          onPropagate={handlePropagate}
          downstreamStages={allDownstream}
          propagationSelections={propagationSelections}
          onPropagationSelectionChange={handlePropagationSelectionToggle}
          onDeleteImage={handleDeleteHistoryItem}
        />
      )}

      {/* Walkthrough prompt dialog */}
      {showWalkthroughPrompt && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-2xl p-6 max-w-sm text-center space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Welcome to the Example</h3>
            <p className="text-sm text-muted-foreground">
              Would you like a guided walkthrough explaining the timeline, tools, and stages?
            </p>
            <div className="flex gap-3 justify-center">
              <Button variant="outline" onClick={() => setShowWalkthroughPrompt(false)}>
                Skip
              </Button>
              <Button onClick={() => { setShowWalkthroughPrompt(false); setWalkthroughActive(true); }}>
                Start Walkthrough
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Walkthrough overlay for examples */}
      <WalkthroughOverlay
        isActive={walkthroughActive}
        onDismiss={() => setWalkthroughActive(false)}
        onStageChange={handleStageChange}
        onImageChange={(url) => setCurrentImage(url)}
        history={history}
      />
      {/* Background AI task indicator */}
      <BackgroundTaskIndicator tasks={backgroundTasks} />
    </div>);

};

export default Index;