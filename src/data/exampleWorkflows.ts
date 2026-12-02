import type { WorkflowStage } from "@/components/StageNavigator";

export interface ExampleStage {
  stage: WorkflowStage;
  imageUrl: string;
  description: string;
}

export interface ExampleWorkflow {
  id: string;
  title: string;
  prompt: string;
  coverImage?: string;
  stages: ExampleStage[];
}

export const exampleWorkflows: ExampleWorkflow[] = [
  {
    id: "super-cat",
    title: "Super Cat",
    prompt: "a kitten",
    coverImage: "/examples/supercat-cover.png",
    stages: [
      { stage: "thumbnailing", imageUrl: "/examples/supercat-layout.png", description: "Frontal sitting pose with symmetrical composition" },
      { stage: "refinement", imageUrl: "/examples/supercat-refine-new.png", description: "Added crown, cape, and S emblem details" },
      { stage: "color", imageUrl: "/examples/supercat-color.png", description: "Red cape and golden crown with blue sky background" },
      { stage: "lighting", imageUrl: "/examples/supercat-lighting.png", description: "Dramatic chiaroscuro with dark moody atmosphere" },
      { stage: "mood", imageUrl: "/examples/supercat-style.png", description: "Cinematic photorealistic rendering with dramatic lighting" },
    ],
  },
  {
    id: "desert-landscape",
    title: "Desert Landscape",
    prompt: "desert landscape",
    stages: [
      { stage: "thumbnailing", imageUrl: "/examples/desert-layout-new.png", description: "Wide vista with cactus, mesas, and rolling dunes" },
      { stage: "refinement", imageUrl: "/examples/desert-refine-new.png", description: "Added clouds and sun to the base layout" },
      { stage: "color", imageUrl: "/examples/desert-color-new.png", description: "Warm sandy yellows, sage greens, and sunset pinks" },
      { stage: "lighting", imageUrl: "/examples/desert-lighting.png", description: "Golden hour sunset with warm atmospheric glow" },
      { stage: "mood", imageUrl: "/examples/desert-style-new.png", description: "Cinematic sunset with dramatic silhouettes" },
    ],
  },
  {
    id: "living-room",
    title: "Living Room",
    prompt: "a cozy living room",
    coverImage: "/examples/livingroom-cover.png",
    stages: [
      { stage: "thumbnailing", imageUrl: "/examples/livingroom-layout.png", description: "Frontal view with sofa, coffee table, and bookshelf" },
      { stage: "refinement", imageUrl: "/examples/livingroom-refine.png", description: "Added curtains, rug, and arc lamp" },
      { stage: "color", imageUrl: "/examples/livingroom-color-2.png", description: "Warm earth tones with accent pillows" },
      { stage: "lighting", imageUrl: "/examples/livingroom-lighting.png", description: "Dramatic chiaroscuro with window light" },
      { stage: "mood", imageUrl: "/examples/livingroom-style.png", description: "Moody cinematic with dramatic shadows" },
    ],
  },
  {
    id: "japanese-garden",
    title: "Japanese Garden",
    prompt: "A serene Japanese garden with a stone bridge over a koi pond",
    stages: [
      { stage: "thumbnailing", imageUrl: "/placeholder.svg", description: "Balanced composition with bridge as focal point" },
      { stage: "refinement", imageUrl: "/placeholder.svg", description: "Detailed stonework, koi fish, and maple leaves" },
      { stage: "color", imageUrl: "/placeholder.svg", description: "Soft greens, warm stone tones, and orange koi accents" },
      { stage: "lighting", imageUrl: "/placeholder.svg", description: "Dappled sunlight through tree canopy" },
      { stage: "mood", imageUrl: "/placeholder.svg", description: "Peaceful watercolor-inspired aesthetic" },
    ],
  },
  {
    id: "cinematic-portrait",
    title: "Cinematic Portrait",
    prompt: "A dramatic portrait with cinematic chiaroscuro lighting",
    stages: [
      { stage: "thumbnailing", imageUrl: "/placeholder.svg", description: "Close-up composition with strong directional lighting" },
      { stage: "refinement", imageUrl: "/placeholder.svg", description: "Refined facial features and fabric texture" },
      { stage: "color", imageUrl: "/placeholder.svg", description: "Deep shadows with warm skin tone highlights" },
      { stage: "lighting", imageUrl: "/placeholder.svg", description: "Single key light with dramatic falloff" },
      { stage: "mood", imageUrl: "/placeholder.svg", description: "Classic cinema look with shallow depth of field" },
    ],
  },
  {
    id: "enchanted-forest",
    title: "Enchanted Forest",
    prompt: "An enchanted forest clearing with bioluminescent mushrooms at dusk",
    stages: [
      { stage: "thumbnailing", imageUrl: "/placeholder.svg", description: "Wide clearing framed by ancient trees" },
      { stage: "refinement", imageUrl: "/placeholder.svg", description: "Added mushroom clusters, fireflies, and moss details" },
      { stage: "color", imageUrl: "/placeholder.svg", description: "Deep emerald with bioluminescent teal and violet accents" },
      { stage: "lighting", imageUrl: "/placeholder.svg", description: "Ambient glow from mushrooms with twilight sky" },
      { stage: "mood", imageUrl: "/placeholder.svg", description: "Ethereal fantasy atmosphere with soft particles" },
    ],
  },
];
