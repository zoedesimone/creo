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
    const { imageUrl, maskUrl, palette, aspectRatio = "square" } = await req.json();
    
    // Extract only hex colors if palette is an object with colors property, otherwise use as-is
    const colors = Array.isArray(palette) ? palette : (palette?.colors || []);
    
    const sizeMap = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio as keyof typeof sizeMap] || "1024x1024";
    
    console.log("Applying colors with mask. Colors extracted:", colors, "size:", imageSize);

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

    // Download image and mask
    const [imageResponse, maskResponse] = await Promise.all([
      fetch(imageUrl),
      fetch(maskUrl)
    ]);

    if (!imageResponse.ok || !maskResponse.ok) {
      throw new Error("Failed to download image or mask");
    }

    const imageBuffer = await imageResponse.arrayBuffer();
    const maskBuffer = await maskResponse.arrayBuffer();

    // Create FormData for OpenAI image edit
    const formData = new FormData();
    formData.append("image", new Blob([imageBuffer], { type: "image/png" }), "image.png");
    formData.append("mask", new Blob([maskBuffer], { type: "image/png" }), "mask.png");
    
    // Use only the extracted color hex values
    const colorList = colors.map((color: string, i: number) => `${i + 1}. ${color}`).join(', ');
    const prompt = `Color the sketch in the masked area using solid color regions like a modern coloring book using ONLY these specific hex colors: ${colorList}. Keep the sketch unchanged but add color to the sketch in the masked regions only.`;
    
    formData.append("prompt", prompt);
    formData.append("model", "gpt-image-1.5");
    formData.append("n", "1");
    formData.append("size", imageSize);
    formData.append("input_fidelity", "high");
    formData.append("output_format", "png");

    console.log("Calling OpenAI with prompt:", prompt);

    const openaiResponse = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
      },
      body: formData,
    });

    if (!openaiResponse.ok) {
      const error = await openaiResponse.text();
      console.error("OpenAI API error:", openaiResponse.status, error);
      throw new Error(`OpenAI API failed: ${openaiResponse.status}`);
    }

    const result = await openaiResponse.json();
    const generatedImageUrl = result.data?.[0]?.url;

    if (!generatedImageUrl) {
      throw new Error("No image URL in OpenAI response");
    }

    console.log("OpenAI generated image:", generatedImageUrl);

    // Download and upload to Supabase storage
    const generatedResponse = await fetch(generatedImageUrl);
    if (!generatedResponse.ok) {
      throw new Error("Failed to download generated image");
    }

    const generatedBuffer = await generatedResponse.arrayBuffer();
    const filename = `colored-${Date.now()}-${crypto.randomUUID()}.png`;

    const { error: uploadError } = await supabase.storage
      .from("sketch-images")
      .upload(filename, generatedBuffer, {
        contentType: "image/png",
        cacheControl: "3600",
      });

    if (uploadError) {
      console.error("Storage upload error:", uploadError);
      throw new Error(`Failed to upload: ${uploadError.message}`);
    }

    const { data: { publicUrl } } = supabase.storage
      .from("sketch-images")
      .getPublicUrl(filename);

    console.log("Successfully colored masked area:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl, promptUsed: prompt }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in apply-colors-with-mask:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to apply colors";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
