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
    const { imageUrl, palette, referenceImageUrl, maskUrl, aspectRatio = "square", hasUserStrokes = false, baseImageUrl } = await req.json();
    
    // Extract only hex colors if palette is an object with colors property, otherwise use as-is
    const colors = Array.isArray(palette) ? palette : (palette?.colors || []);
    
    console.log("Autocompleting colors. Colors extracted:", colors, "Has reference:", !!referenceImageUrl, "Has mask:", !!maskUrl);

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

    // Download the image
    const imageResponse = await fetch(imageUrl);
    if (!imageResponse.ok) {
      throw new Error("Failed to download composite image");
    }
    const imageBuffer = await imageResponse.arrayBuffer();

    // Use only the extracted color hex values
    const colorList = colors.map((color: string, i: number) => `${i + 1}. ${color}`).join(', ');
    
    let generatedBuffer: ArrayBuffer;

    if (referenceImageUrl) {
      // === REFERENCE-BASED COLORING via Analyze-then-Apply ===
      // 1) Analyze reference colors with Responses Vision
      // 2) Apply to target with Edits API to preserve target composition

      // Use direct image inputs for Responses API analysis/fallback.
      // This avoids data-URL re-encoding issues and keeps reference handling robust.
      const targetImageInput = imageUrl;
      const referenceImageInput = referenceImageUrl;

      // Step 1: Analyze reference color image (text-only output)
      console.log("Step 1: Analyzing reference color image with Responses Vision...");
      const analysisResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: "Analyze this colored reference image and output a precise color map for transfer. For each visible object/region, provide object name, dominant color(s), approximate hex values, and local shading/gradient notes. Be exhaustive. Return only the numbered color map."
                },
                {
                  type: "input_image",
                  image_url: referenceImageInput
                }
              ]
            }
          ]
        }),
      });

      let colorMap = "";
      let analysisLooksInvalid = false;

      if (!analysisResponse.ok) {
        const error = await analysisResponse.text();
        console.warn("Reference color analysis failed; using fallback generation:", analysisResponse.status, error);
        analysisLooksInvalid = true;
      } else {
        const analysisResult = await analysisResponse.json();
        colorMap = (analysisResult.output || [])
          .flatMap((item: any) => item?.content || [])
          .filter((c: any) => c?.type === "output_text" && typeof c.text === "string")
          .map((c: any) => c.text)
          .join("\n")
          .trim();

        analysisLooksInvalid = !colorMap || /unable to analyze|can't analyze|cannot analyze|can't view|cannot view|do not have the ability|i'm unable/i.test(colorMap);
      }

      if (analysisLooksInvalid) {
        // Fallback: direct dual-image reference generation to avoid blank/incorrect color maps
        console.warn("Color analysis was weak/invalid, falling back to direct reference generation");
        const fallbackPrompt = "You are given two images. Image 1 is TARGET composition: preserve every object, line, and placement exactly. Image 2 is COLOR REFERENCE: transfer its colors and rendering style as faithfully as possible onto Image 1. Do not remove or omit any element from Image 1. Any new elements in Image 1 should be colored coherently using Image 2 palette. No text, labels, swatches, or annotations.";

        const openaiResponse = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-4.1",
            input: [
              {
                role: "user",
                content: [
                  { type: "input_text", text: fallbackPrompt },
                  { type: "input_image", image_url: targetImageInput },
                  { type: "input_image", image_url: referenceImageInput },
                ],
              },
            ],
            tools: [{ type: "image_generation", size: aspectRatio === "widescreen" ? "1792x1024" : aspectRatio === "vertical" ? "1024x1792" : "1024x1024" }],
          }),
        });

        if (!openaiResponse.ok) {
          const error = await openaiResponse.text();
          console.error("Fallback Responses API error:", openaiResponse.status, error);
          throw new Error(`Fallback color generation failed: ${openaiResponse.status}`);
        }

        const result = await openaiResponse.json();
        let b64Image: string | null = null;
        for (const item of result.output || []) {
          if (item.type === "image_generation_call" && item.result) {
            b64Image = item.result;
            break;
          }
        }
        if (!b64Image) throw new Error("No generated image in fallback Responses output");

        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        generatedBuffer = imageData.buffer;
      } else {
        console.log("Color map extracted:", colorMap.substring(0, 300) + "...");

        // Step 2: Apply colors to the target sketch using the Edits API
        const acSize = aspectRatio === "widescreen" ? "1792x1024" : aspectRatio === "vertical" ? "1024x1792" : "1024x1024";
        const hasMask = !!maskUrl;

        let maskBuffer: ArrayBuffer | null = null;
        if (hasMask) {
          if (maskUrl.startsWith("data:")) {
            const b64Part = maskUrl.split(",")[1] || "";
            const maskBytes = Uint8Array.from(atob(b64Part), c => c.charCodeAt(0));
            maskBuffer = maskBytes.buffer;
          } else {
            const maskResponse = await fetch(maskUrl);
            if (!maskResponse.ok) throw new Error("Failed to download mask image");
            maskBuffer = await maskResponse.arrayBuffer();
          }
        }

        const editPrompt = hasMask
          ? `ONLY modify pixels inside the transparent (masked) areas. Apply colors from this reference color map as faithfully as possible. Keep all non-masked pixels exactly unchanged. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes at full opacity and sharpness — color goes BEHIND/UNDER lines, never over them. Do NOT soften, blur, or remove any lines. Do NOT change geometry or composition. Do NOT add text, labels, hex codes, color swatches, or annotations.\n\nCOLOR MAP:\n${colorMap}`
          : `Color this sketch image using this reference color map as faithfully as possible. Every element should match corresponding reference colors while preserving exact target composition. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes at full opacity and sharpness — color goes BEHIND/UNDER lines like a coloring book, never over them. Fill regions cleanly between the lines. Do NOT soften, blur, or remove any lines. Do NOT change geometry or composition. Do NOT add text, labels, hex codes, color swatches, or annotations.\n\nCOLOR MAP:\n${colorMap}`;

        console.log("Step 2: Applying colors via Edits API with extracted color map");

        const formData = new FormData();
        formData.append("image", new Blob([imageBuffer], { type: "image/png" }), "image.png");
        if (maskBuffer) {
          formData.append("mask", new Blob([maskBuffer], { type: "image/png" }), "mask.png");
        }
        formData.append("prompt", editPrompt);
        formData.append("model", "gpt-image-1.5");
        formData.append("n", "1");
        formData.append("size", acSize);
        formData.append("input_fidelity", "high");
        formData.append("output_format", "png");

        const openaiResponse = await fetch("https://api.openai.com/v1/images/edits", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${OPENAI_API_KEY}`,
          },
          body: formData,
        });

        if (!openaiResponse.ok) {
          const error = await openaiResponse.text();
          console.error("OpenAI Edits API error:", openaiResponse.status, error);
          throw new Error(`OpenAI Edits API failed: ${openaiResponse.status}`);
        }

        const result = await openaiResponse.json();
        const b64Image = result.data?.[0]?.b64_json;
        const generatedImageUrl = result.data?.[0]?.url;

        if (b64Image) {
          const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
          generatedBuffer = imageData.buffer;
        } else if (generatedImageUrl) {
          const generatedResponse = await fetch(generatedImageUrl);
          if (!generatedResponse.ok) throw new Error("Failed to download generated image");
          generatedBuffer = await generatedResponse.arrayBuffer();
        } else {
          throw new Error("No image in OpenAI response");
        }
      }
    } else if (hasUserStrokes) {
      // === USER STROKES MODE: Vision-analyze painted colors, then apply precisely ===
      const acSize = aspectRatio === "widescreen" ? "1792x1024" : aspectRatio === "vertical" ? "1024x1792" : "1024x1024";
      console.log("User strokes detected — using vision analysis to extract color intent");
      console.log("Has separate base image:", !!baseImageUrl);

      // Helper for chunked base64 encoding
      const toBase64 = (buf: ArrayBuffer): string => {
        const bytes = new Uint8Array(buf);
        let binary = "";
        const chunkSize = 8192;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
          binary += String.fromCharCode(...chunk);
        }
        return btoa(binary);
      };

      // imageBuffer = composite with strokes (for vision analysis)
      const imageB64 = `data:image/png;base64,${toBase64(imageBuffer)}`;

      // Download clean base image for the Edits API (without user strokes baked in)
      let cleanImageBuffer: ArrayBuffer;
      if (baseImageUrl) {
        const baseResp = await fetch(baseImageUrl);
        if (!baseResp.ok) {
          console.warn("Failed to download base image, falling back to composite");
          cleanImageBuffer = imageBuffer;
        } else {
          cleanImageBuffer = await baseResp.arrayBuffer();
          console.log("Using clean base image for Edits API");
        }
      } else {
        cleanImageBuffer = imageBuffer;
      }

      // Step 1: Vision analysis — identify what colors the user painted and where
      const analysisResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: `This is a sketch/line drawing with rough color brush strokes painted by the user on top. The colored strokes indicate the user's intent for what color each object/region should be.

Analyze the image and produce a PRECISE COLOR ASSIGNMENT MAP:
- For each colored region, identify: the OBJECT underneath the paint stroke, the EXACT COLOR the user painted (hex value), and the LOCATION
- For each uncolored region, identify: the OBJECT and suggest the most natural/appropriate color based on context and the user's existing color choices
- Be exhaustive — cover every visible object and region

Format as a numbered list:
1. [object] → [hex color] (user-painted / suggested)
2. ...

Return ONLY the color assignment map, no other text.`
                },
                {
                  type: "input_image",
                  image_url: imageB64
                }
              ]
            }
          ]
        }),
      });

      let colorAssignment = "";
      if (analysisResponse.ok) {
        const result = await analysisResponse.json();
        colorAssignment = (result.output || [])
          .flatMap((item: any) => item?.content || [])
          .filter((c: any) => c?.type === "output_text" && typeof c.text === "string")
          .map((c: any) => c.text)
          .join("\n")
          .trim();
      }

      console.log("Color assignment map:", colorAssignment.substring(0, 400));

      // Step 2: Apply the color map with Edits API on the CLEAN base image (no strokes)
      // No mask is used — the AI colors the entire image guided by the color assignment map.
      // This avoids hard boundary artifacts between user-painted and AI-filled regions.
      const editPrompt = colorAssignment
        ? `Color this sketch image using the following color assignment map. Apply the EXACT colors specified to the corresponding objects. For objects marked "suggested", use the suggested color. The image MUST be fully colored — do NOT leave any region white or uncolored.

CRITICAL RULES:
1. Preserve ALL black linework, outlines, contours, and sketch strokes at FULL opacity and sharpness. Lines must remain razor-crisp and completely unmodified.
2. Color goes BEHIND/UNDER the lines like a professional coloring book — never over, through, or blending into lines.
3. Each colored region must have CLEAN, EVEN fills — no blobby, smeared, or watercolor-like bleeding.
4. Sharp, clean edges where colors meet lines.
5. Do NOT change geometry, composition, or any structural element.
6. Do NOT add any text, labels, hex codes, color swatches, or annotations.
7. EVERY region of the image must receive color — no white/blank areas unless the assigned color is white.

COLOR ASSIGNMENT MAP:
${colorAssignment}`
        : `Color this entire sketch image. Apply natural, appropriate colors to all regions. The entire image MUST be fully colored — do NOT leave any region white or uncolored.

CRITICAL RULES:
1. Preserve ALL black linework at FULL opacity and sharpness — lines must stay razor-crisp.
2. Color goes BEHIND/UNDER lines like a coloring book.
3. Clean, even fills — no blobby or smeared regions.
4. Do NOT change geometry or composition.
5. Do NOT add text, labels, or annotations.
6. EVERY region must receive color — no white/blank areas unless intentionally white.${colors.length > 0 ? `\n\nUse these colors as additional guidance: ${colorList}` : ''}`;

      const formData = new FormData();
      // Send the CLEAN base image (without user strokes) to the Edits API
      formData.append("image", new Blob([cleanImageBuffer], { type: "image/png" }), "image.png");
      formData.append("prompt", editPrompt);
      formData.append("model", "gpt-image-1.5");
      formData.append("n", "1");
      formData.append("size", acSize);
      formData.append("input_fidelity", "high");
      formData.append("output_format", "png");

      console.log("Calling Edits API with vision-derived color map, prompt length:", editPrompt.length);

      const openaiResponse = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { "Authorization": `Bearer ${OPENAI_API_KEY}` },
        body: formData,
      });

      if (!openaiResponse.ok) {
        const error = await openaiResponse.text();
        console.error("OpenAI API error:", openaiResponse.status, error);
        throw new Error(`OpenAI API failed: ${openaiResponse.status}`);
      }

      const result = await openaiResponse.json();
      const b64Image = result.data?.[0]?.b64_json;
      const generatedImageUrl = result.data?.[0]?.url;

      if (b64Image) {
        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        generatedBuffer = imageData.buffer;
      } else if (generatedImageUrl) {
        const generatedResponse = await fetch(generatedImageUrl);
        if (!generatedResponse.ok) throw new Error("Failed to download generated image");
        generatedBuffer = await generatedResponse.arrayBuffer();
      } else {
        throw new Error("No image in OpenAI response");
      }
    } else {
      // === NORMAL AUTOCOMPLETE: Use Edits API (no reference, no user strokes) ===
      const acSize = aspectRatio === "widescreen" ? "1792x1024" : aspectRatio === "vertical" ? "1024x1792" : "1024x1024";
      
      const hasMask = !!maskUrl;
      let prompt: string;
      if (hasMask) {
        prompt = colors.length > 0
          ? `ONLY modify pixels inside the transparent (masked) areas using palette: ${colorList}. Every non-masked pixel MUST remain exactly as-is, pixel-identical, unchanged. The mask defines the exact boundary, not the subject. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes with full opacity and sharpness — color must go BEHIND/UNDER the lines like a coloring book, never over them. Do NOT soften, blur, or thicken any lines. Do NOT change geometry or composition. Do NOT add any text, labels, hex codes, color swatches, or annotations.`
          : `ONLY modify pixels inside the transparent (masked) areas using the most natural and appropriate colors for the scene depicted. Every non-masked pixel MUST remain exactly as-is, pixel-identical, unchanged. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes with full opacity and sharpness — color must go BEHIND/UNDER the lines like a coloring book, never over them. Do NOT soften, blur, or thicken any lines. Do NOT change geometry or composition. Do NOT add any text, labels, hex codes, color swatches, or annotations.`;
      } else {
        prompt = colors.length > 0
          ? `Color the whole image using this palette: ${colorList}. The ENTIRE image must be fully colored — do NOT leave any region white or uncolored unless the palette specifically includes white. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes at full opacity and sharpness — color goes BEHIND/UNDER lines like a coloring book, never over them. Fill regions cleanly between the lines. Do NOT soften, blur, or remove any lines. Do NOT change geometry, lines, or composition. Do NOT add any text, labels, hex codes, color swatches, or annotations.`
          : `Color this sketch image using the most natural and appropriate colors for the scene depicted. The ENTIRE image must be fully colored — do NOT leave any region white or uncolored. CRITICAL: Preserve ALL black linework, outlines, and sketch strokes at full opacity and sharpness — color goes BEHIND/UNDER lines like a coloring book, never over them. Fill regions cleanly between the lines. Do NOT soften, blur, or remove any lines. Do NOT change geometry, lines, or composition. Do NOT add any text, labels, hex codes, color swatches, or annotations.`;
      }

      let maskBuffer: ArrayBuffer | null = null;
      if (hasMask) {
        if (maskUrl.startsWith("data:")) {
          const b64Part = maskUrl.split(",")[1] || "";
          const maskBytes = Uint8Array.from(atob(b64Part), c => c.charCodeAt(0));
          maskBuffer = maskBytes.buffer;
        } else {
          const maskResponse = await fetch(maskUrl);
          if (!maskResponse.ok) throw new Error("Failed to download mask image");
          maskBuffer = await maskResponse.arrayBuffer();
        }
      }

      const formData = new FormData();
      formData.append("image", new Blob([imageBuffer], { type: "image/png" }), "image.png");
      if (maskBuffer) {
        formData.append("mask", new Blob([maskBuffer], { type: "image/png" }), "mask.png");
      }
      formData.append("prompt", prompt);
      formData.append("model", "gpt-image-1.5");
      formData.append("n", "1");
      formData.append("size", acSize);
      formData.append("input_fidelity", "high");
      formData.append("output_format", "png");

      console.log("Calling OpenAI Edits API (no reference, hasMask:", hasMask, ") with prompt:", prompt);

      const openaiResponse = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { "Authorization": `Bearer ${OPENAI_API_KEY}` },
        body: formData,
      });

      if (!openaiResponse.ok) {
        const error = await openaiResponse.text();
        console.error("OpenAI API error:", openaiResponse.status, error);
        throw new Error(`OpenAI API failed: ${openaiResponse.status}`);
      }

      const result = await openaiResponse.json();
      const b64Image = result.data?.[0]?.b64_json;
      const generatedImageUrl = result.data?.[0]?.url;

      if (b64Image) {
        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        generatedBuffer = imageData.buffer;
      } else if (generatedImageUrl) {
        const generatedResponse = await fetch(generatedImageUrl);
        if (!generatedResponse.ok) throw new Error("Failed to download generated image");
        generatedBuffer = await generatedResponse.arrayBuffer();
      } else {
        throw new Error("No image in OpenAI response");
      }
    }

    const filename = `color-autocomplete-${Date.now()}-${crypto.randomUUID()}.png`;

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

    console.log("Successfully autocompleted colors:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in autocomplete-colors:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to autocomplete colors";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});