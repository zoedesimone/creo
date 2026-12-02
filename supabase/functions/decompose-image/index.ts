import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const STAGE_PROMPTS = [
  {
    stage: "thumbnailing",
    prompt:
      "Convert this image into a minimal black-line sketch on a white background. Only outlines and basic shapes — no color, no shading, no gradients, no textures. Think simple architectural/concept sketch.",
    description: "Minimal line sketch",
  },
  {
    stage: "refinement",
    prompt:
      "Convert this image into a clean, simplified line drawing on a white background. Use fewer strokes than a full sketch — capture the main forms and key contours with confident, minimal lines. No hatching, no heavy texturing, no shading, no color. Think clean architectural line drawing with moderate detail.",
    description: "Simplified line drawing",
  },
  {
    stage: "color",
    prompt:
      "Create a flat-colored illustration version of this image matching the original color palette. Keep visible sketch-like outlines and strokes — do NOT make it photorealistic. Think colored concept art or storyboard frame.",
    description: "Colored sketch",
  },
  {
    stage: "lighting",
    prompt:
      "Create an illustration version of this image with realistic shadows and lighting that match the original photo's light direction and intensity. Keep it as a polished colored illustration — not fully photorealistic. Think cinematic illustration with dramatic lighting.",
    description: "Shaded illustration",
  },
];

async function fetchImageAsBlob(url: string): Promise<Blob> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch image: ${resp.status}`);
  return await resp.blob();
}

async function generateStageImage(
  imageBlob: Blob,
  prompt: string,
  apiKey: string,
  size: string
): Promise<string> {
  const formData = new FormData();
  formData.append("model", "gpt-image-2.6-flare");
  formData.append("image", new Blob([imageBlob], { type: "image/png" }), "image.png");
  formData.append("prompt", prompt);
  formData.append("size", size);
  formData.append("n", "1");

  const response = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
  });

  if (!response.ok) {
    const error = await response.text();
    console.error("OpenAI API error:", response.status, error);
    throw new Error(`OpenAI API error: ${response.status}`);
  }

  const data = await response.json();
  return data.data[0].b64_json;
}

async function uploadImage(
  supabase: any,
  b64: string,
  prefix: string
): Promise<string> {
  const imageData = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const blob = new Blob([imageData], { type: "image/png" });
  const filename = `${prefix}-${Date.now()}-${crypto.randomUUID()}.png`;

  const { error } = await supabase.storage
    .from("sketch-images")
    .upload(filename, blob, { contentType: "image/png", cacheControl: "3600" });

  if (error) throw new Error(`Upload failed: ${error.message}`);

  const {
    data: { publicUrl },
  } = supabase.storage.from("sketch-images").getPublicUrl(filename);
  return publicUrl;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageUrl, aspectRatio = "square" } = await req.json();
    if (!imageUrl) throw new Error("imageUrl is required");

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey)
      throw new Error("Supabase env vars not configured");
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const sizeMap: Record<string, string> = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const size = sizeMap[aspectRatio] || "1024x1024";

    console.log("Decomposing image:", imageUrl);
    console.log("Aspect ratio:", aspectRatio, "Size:", size);

    // Fetch the original image once
    const originalBlob = await fetchImageAsBlob(imageUrl);
    console.log("Original image fetched, size:", originalBlob.size);

    const stages: Array<{ stage: string; imageUrl: string; description: string }> = [];

    // Process each stage sequentially (each depends on the API being available)
    for (const sp of STAGE_PROMPTS) {
      console.log(`Processing stage: ${sp.stage}...`);
      const b64 = await generateStageImage(originalBlob, sp.prompt, OPENAI_API_KEY, size);
      const url = await uploadImage(supabase, b64, `decompose-${sp.stage}`);
      stages.push({ stage: sp.stage, imageUrl: url, description: sp.description });
      console.log(`Stage ${sp.stage} complete: ${url}`);
    }

    // Final stage = original image itself
    stages.push({
      stage: "mood",
      imageUrl: imageUrl,
      description: "Original image (final style)",
    });

    console.log("Decomposition complete, returning", stages.length, "stages");

    return new Response(JSON.stringify({ stages }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error in decompose-image:", error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Failed to decompose image",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
