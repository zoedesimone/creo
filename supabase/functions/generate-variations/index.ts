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
    const { imageUrl, maskUrl, basePrompt, aspectRatio = "square" } = await req.json();
    
    const sizeMap = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio as keyof typeof sizeMap] || "1024x1024";
    
    console.log("Generating variations for prompt:", basePrompt, "size:", imageSize);

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is not configured");
    }

    // Directly use the user's prompt without rewriting
    const variations = [{
      prompt: basePrompt,
      description: "User's refinement"
    }];

    console.log("Using user prompt:", basePrompt);

    // Step 2: For each variation, call OpenAI image edit API
    // Use the same logic as edit-image function
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Supabase environment variables not configured");
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const results = [];

    // Convert base64 data URLs to blobs (do this once)
    const inputImageBlob = await fetch(imageUrl).then((r) => r.blob());
    const maskBlob = await fetch(maskUrl).then((r) => r.blob());

    for (const variant of variations) {
      try {
        console.log("Generating image with raw user prompt:", variant.prompt);

        // Use user's prompt directly without enhancement
        const userPrompt = variant.prompt;

        // Create form data for OpenAI API
        const formData = new FormData();
        formData.append("model", "gpt-image-1.5");
        formData.append("image", inputImageBlob, "image.png");
        formData.append("mask", maskBlob, "mask.png");
        formData.append("prompt", userPrompt);
        formData.append("size", imageSize);
        formData.append("n", "1");
        formData.append("input_fidelity", "high");
        formData.append("output_format", "png");

        const editResponse = await fetch("https://api.openai.com/v1/images/edits", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${OPENAI_API_KEY}`,
          },
          body: formData,
        });

        if (!editResponse.ok) {
          const error = await editResponse.text();
          console.error("OpenAI edit error:", editResponse.status, error);
          throw new Error(`Failed to edit image: ${editResponse.status}`);
        }

        const editData = await editResponse.json();
        const b64Image = editData.data[0].b64_json;

        // Upload to Supabase Storage
        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        const imageBlob = new Blob([imageData], { type: "image/png" });
        const filename = `variation-${Date.now()}-${crypto.randomUUID()}.png`;

        const { error: uploadError } = await supabase.storage
          .from("sketch-images")
          .upload(filename, imageBlob, {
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

        results.push({
          imageUrl: publicUrl,
          prompt: variant.prompt,
          description: variant.description
        });

        console.log("Successfully generated variation:", variant.description);
      } catch (error) {
        console.error("Error generating variation:", variant.description, error);
        // Continue with other variations even if one fails
      }
    }

    if (results.length === 0) {
      throw new Error("Failed to generate any variations");
    }

    console.log(`Successfully generated ${results.length} variations`);

    return new Response(
      JSON.stringify({ variations: results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in generate-variations:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate variations";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
