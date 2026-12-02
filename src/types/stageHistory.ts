import type { WorkflowStage } from "@/components/StageNavigator";
import type { LightSource } from "@/components/LightingEditor";

/**
 * Records the settings used when a stage was last applied,
 * enabling downstream propagation (re-applying with the same settings).
 */

export interface RefinementStageSettings {
  prompt: string;
  maskDataUrl: string;
}

export interface ColorStageSettings {
  type: 'autocomplete' | 'apply-with-mask' | 'manual-save';
  palette: string[];
  maskDataUrl?: string;
  colorDataUrl?: string;
}

export interface LightingStageSettings {
  lightSources: LightSource[];
}

export interface StyleStageSettings {
  styleId: string;
  styleLabel: string;
  styleDescription: string;
}

export interface AppliedStageSettings {
  refinement?: RefinementStageSettings;
  color?: ColorStageSettings;
  lighting?: LightingStageSettings;
  style?: StyleStageSettings;
}

/** Union of all stage-specific settings snapshots. */
export type StageSettingsSnapshot = RefinementStageSettings | ColorStageSettings | LightingStageSettings | StyleStageSettings;

/** Extract the settings for a specific stage from a snapshot. */
export function extractStageSettings(
  snapshot: StageSettingsSnapshot | undefined,
  stage: WorkflowStage
): Partial<AppliedStageSettings> {
  if (!snapshot) return {};
  if (stage === 'refinement') return { refinement: snapshot as RefinementStageSettings };
  if (stage === 'color') return { color: snapshot as ColorStageSettings };
  if (stage === 'lighting') return { lighting: snapshot as LightingStageSettings };
  if (stage === 'mood') return { style: snapshot as StyleStageSettings };
  return {};
}

/** The ordered list of stages that can be propagated (after thumbnailing). */
export const PROPAGATION_ORDER: WorkflowStage[] = ['refinement', 'color', 'lighting', 'mood'];

export function getDownstreamStages(currentStage: WorkflowStage): WorkflowStage[] {
  const idx = PROPAGATION_ORDER.indexOf(currentStage);
  if (idx === -1) {
    // If we're at thumbnailing, all propagation stages are downstream
    if (currentStage === 'thumbnailing') {
      return [...PROPAGATION_ORDER];
    }
    return [];
  }
  return PROPAGATION_ORDER.slice(idx + 1);
}

export function getAppliedDownstreamStages(
  currentStage: WorkflowStage,
  appliedSettings: AppliedStageSettings
): WorkflowStage[] {
  const downstream = getDownstreamStages(currentStage);
  return downstream.filter(stage => {
    if (stage === 'refinement') return !!appliedSettings.refinement;
    if (stage === 'color') return !!appliedSettings.color;
    if (stage === 'lighting') return !!appliedSettings.lighting;
    if (stage === 'mood') return !!appliedSettings.style;
    return false;
  });
}
