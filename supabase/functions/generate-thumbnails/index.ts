import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Retry helper function for storage uploads
async function uploadWithRetry(
  supabase: any,
  filename: string,
  imageBlob: Blob,
  maxRetries = 3
) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const { data, error } = await supabase.storage
        .from("sketch-images")
        .upload(filename, imageBlob, {
          contentType: "image/png",
          cacheControl: "3600",
        });

      if (!error) {
        return { data, error: null };
      }

      // If it's the last attempt, return the error
      if (attempt === maxRetries) {
        return { data: null, error };
      }

      // Wait before retrying (exponential backoff)
      const waitTime = Math.pow(2, attempt) * 1000;
      console.log(`Upload attempt ${attempt} failed, retrying in ${waitTime}ms...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    } catch (e) {
      if (attempt === maxRetries) {
        return { data: null, error: e };
      }
      const waitTime = Math.pow(2, attempt) * 1000;
      console.log(`Upload attempt ${attempt} threw error, retrying in ${waitTime}ms...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
  }
  return { data: null, error: new Error("Max retries exceeded") };
}

const viewpoints = [
  { id: "worm", label: "Worm View", instruction: "from a very low worm's eye view looking up" },
  { id: "bird", label: "Bird View", instruction: "from a high bird's eye view looking down" },
  { id: "closeup", label: "Close Up", instruction: "as a close-up view with tight framing" },
  { id: "frontal", label: "Frontal View", instruction: "from a direct frontal view at eye level" },
  { id: "side", label: "Side View", instruction: "from a side profile view" },
  { id: "axonometric", label: "Axonometric", instruction: "from an axonometric/isometric perspective" },
];

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { prompt, count = 6, aspectRatio = "square", mode = "viewpoints" } = await req.json();
    console.log(`Generating ${count} thumbnail variations for prompt:`, prompt, `with aspect ratio:`, aspectRatio, `mode:`, mode);

    // Map aspect ratio to OpenAI image sizes
    const sizeMap = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio as keyof typeof sizeMap] || "1024x1024";

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is not configured");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Supabase environment variables not configured");
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // If viewpoints mode, expand the prompt into a detailed scene description first
    let basePrompt = prompt;
    if (mode === "viewpoints") {
      const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
      if (GEMINI_API_KEY) {
        console.log("Expanding prompt for viewpoints mode...");
        try {
          const expandRes = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${GEMINI_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "gemini-flash-lite-latest",
              messages: [
                {
                  role: "system",
                  content: "You are a scene description assistant. Given a short creative prompt, expand it into a detailed 2-3 sentence description of a specific scene. Include: specific objects and their positions (left, right, center, foreground, background), materials/textures, and spatial relationships. Be concrete and specific so that multiple artists could draw the same scene from your description. Do not include camera angle or viewpoint information."
                },
                { role: "user", content: prompt }
              ],
            }),
          });
          if (expandRes.ok) {
            const expandData = await expandRes.json();
            const expanded = expandData.choices?.[0]?.message?.content;
            if (expanded) {
              basePrompt = expanded;
              console.log("Expanded prompt:", basePrompt);
            }
          } else {
            console.warn("Prompt expansion failed, using original prompt. Status:", expandRes.status);
          }
        } catch (e) {
          console.warn("Prompt expansion error, using original prompt:", e);
        }
      }
    }

    // Select viewpoints to use (first 'count' viewpoints)
    const selectedViewpoints = viewpoints.slice(0, count);

    // Generate all thumbnails in parallel
    const thumbnailPromises = selectedViewpoints.map(async (viewpoint) => {
      const viewpointPrompt = `${basePrompt}, shown ${viewpoint.instruction}
      
Requirements:
- Use a pure white background (#FFFFFF) with no texture or shading
- Use a sketch or line art style with minimal detail
- Simple composition showing the layout from this viewpoint
- Use simple lines, basic shapes, and minimal shading
- Focus on composition and spatial arrangement
- Use loose, gestural lines rather than precise drawing
- Black and white sketch only
- CRITICAL: Generate in ${aspectRatio} format (${imageSize}). Maintain these exact proportions.`;

      const response = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-image-2.6-flare",
          prompt: viewpointPrompt,
          size: imageSize,
          n: 1,
          output_format: "png",
        }),
      });

      if (!response.ok) {
        const error = await response.text();
        console.error(`OpenAI API error for ${viewpoint.label}:`, response.status, error);
        throw new Error(`OpenAI API error for ${viewpoint.label}: ${response.status}`);
      }

      const data = await response.json();
      const b64Image = data.data[0].b64_json;

      // Decode base64 to blob
      const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
      const imageBlob = new Blob([imageData], { type: "image/png" });

      // Generate unique filename
      const filename = `thumbnail-${viewpoint.id}-${Date.now()}-${crypto.randomUUID()}.png`;

      // Upload to Storage with retry logic
      const { data: uploadData, error: uploadError } = await uploadWithRetry(
        supabase,
        filename,
        imageBlob
      );

      if (uploadError) {
        console.error(`Storage upload error for ${viewpoint.label} after retries:`, uploadError);
        throw new Error(`Failed to upload ${viewpoint.label}: ${uploadError.message || uploadError}`);
      }

      // Get public URL
      const { data: { publicUrl } } = supabase.storage
        .from("sketch-images")
        .getPublicUrl(filename);

      console.log(`${viewpoint.label} generated:`, publicUrl);

      return {
        id: crypto.randomUUID(),
        url: publicUrl,
        viewpoint: viewpoint.label,
        viewpointId: viewpoint.id,
      };
    });

    const thumbnails = await Promise.all(thumbnailPromises);

    console.log(`Successfully generated ${thumbnails.length} thumbnails`);

    return new Response(
      JSON.stringify({ thumbnails }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in generate-thumbnails:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate thumbnails";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
