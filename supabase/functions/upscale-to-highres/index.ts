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
    const { imageUrl, aspectRatio = "square" } = await req.json();
    console.log("Upscaling image to high-res:", imageUrl, "with aspect ratio:", aspectRatio);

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

    // Download the input image
    const inputImageBlob = await fetch(imageUrl).then((r) => r.blob());

    // Upscale prompt — no composition changes
    const highResPrompt = `Sharpen and enhance details of this image. Do NOT add new elements, change composition, or alter the layout. Preserve all existing content exactly. Maintain the exact ${aspectRatio} format (${imageSize}).`;

    // Create form data for the OpenAI API — no mask (preserve everything)
    const formData = new FormData();
    formData.append("model", "gpt-image-1.5");
    formData.append("image", inputImageBlob, "image.png");
    formData.append("prompt", highResPrompt);
    formData.append("size", imageSize);
    formData.append("n", "1");
    formData.append("input_fidelity", "high");
    formData.append("output_format", "png");

    const response = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const error = await response.text();
      console.error("OpenAI API error:", response.status, error);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const b64Image = data.data[0].b64_json;

    // Upload to Supabase Storage
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Supabase environment variables not configured");
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Decode base64 to blob
    const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
    const highResBlob = new Blob([imageData], { type: "image/png" });

    // Generate unique filename
    const filename = `highres-${Date.now()}-${crypto.randomUUID()}.png`;

    // Upload to Storage
    const { error: uploadError } = await supabase.storage
      .from("sketch-images")
      .upload(filename, highResBlob, {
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

    console.log("High-res image generated and uploaded successfully:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in upscale-to-highres:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to upscale image";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
