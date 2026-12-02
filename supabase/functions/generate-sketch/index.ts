import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { prompt, aspectRatio = "square" } = await req.json();
    console.log("Generating sketch with prompt:", prompt, "with aspect ratio:", aspectRatio);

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

    const sketchPrompt = `Generating image with prompt: "${prompt}"
Requirements:
- Use a TRANSPARENT background (alpha = 0) with no background color
- Draw lines in black or dark colors with full opacity
- Use a sketch or line art style with minimal detail
- Only include elements explicitly mentioned in the original prompt
- Match the abstraction level of the original prompt
- Use simple lines, basic shapes, and minimal shading
- Focus on the core concept without decorative or stylistic additions
- If no specific colors are mentioned in the original prompt, use black lines only
- Prefer rough, simple, and unpolished sketch style over refined or detailed artwork
- Use loose, gestural lines rather than precise or technical drawing
- CRITICAL: Generate a ${aspectRatio} format image (${imageSize}). Maintain these exact proportions throughout.
- CRITICAL: The background MUST be fully transparent (PNG with alpha channel)`;

    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-image-2.6-flare",
        prompt: sketchPrompt,
        size: imageSize,
        n: 1,
        output_format: "png",
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.error("OpenAI API error:", response.status, error);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    // GPT Image models return base64 in the b64_json field
    const b64Image = data.data[0].b64_json;

    // Upload to Supabase Storage instead of returning base64
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Supabase environment variables not configured");
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Decode base64 to blob
    const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
    const imageBlob = new Blob([imageData], { type: "image/png" });

    // Generate unique filename
    const filename = `sketch-${Date.now()}-${crypto.randomUUID()}.png`;

    // Upload to Storage
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from("sketch-images")
      .upload(filename, imageBlob, {
        contentType: "image/png",
        cacheControl: "3600",
      });

    if (uploadError) {
      console.error("Storage upload error:", uploadError);
      throw new Error(`Failed to upload image: ${uploadError.message}`);
    }

    // Get public URL
    const { data: { publicUrl } } = supabase.storage
      .from("sketch-images")
      .getPublicUrl(filename);

    console.log("Sketch generated and uploaded successfully:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in generate-sketch:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate sketch";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
