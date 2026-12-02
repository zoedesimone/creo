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
    const { imageUrl, preset, customPrompt, palette, aspectRatio = "square", referenceImageUrl, maskUrl } = await req.json();
    console.log("Applying mood palette:", { preset, customPrompt: customPrompt?.slice(0, 80), aspectRatio, hasReference: !!referenceImageUrl });

    const sizeMap: Record<string, string> = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio] || "1024x1024";

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) throw new Error("Supabase env vars not configured");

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

    let generatedBuffer: ArrayBuffer;

    if (referenceImageUrl) {
      // === REFERENCE-BASED STYLING via Responses API ===
      console.log("Using Responses API with visual style reference");

      // Fetch target image
      let targetBuffer: ArrayBuffer;
      if (imageUrl.startsWith("data:")) {
        const b64Part = imageUrl.split(",")[1] || "";
        const bytes = Uint8Array.from(atob(b64Part), c => c.charCodeAt(0));
        targetBuffer = bytes.buffer;
      } else {
        const resp = await fetch(imageUrl);
        if (!resp.ok) throw new Error("Failed to download target image");
        targetBuffer = await resp.arrayBuffer();
      }

      // Fetch reference image
      let refBuffer: ArrayBuffer;
      if (referenceImageUrl.startsWith("data:")) {
        const b64Part = referenceImageUrl.split(",")[1] || "";
        const bytes = Uint8Array.from(atob(b64Part), c => c.charCodeAt(0));
        refBuffer = bytes.buffer;
      } else {
        const resp = await fetch(referenceImageUrl);
        if (!resp.ok) throw new Error("Failed to download reference image");
        refBuffer = await resp.arrayBuffer();
      }

      const targetB64 = `data:image/png;base64,${toBase64(targetBuffer)}`;
      const refB64 = `data:image/png;base64,${toBase64(refBuffer)}`;

      const prompt = `You are given two images. Image 1 is the TARGET -- preserve its composition, layout, subjects, and poses exactly. Do not add, remove, move, or resize anything from Image 1. Image 2 is the STYLE REFERENCE -- you must replicate its exact visual rendering style, artistic technique, textures, color grading, brush strokes, material quality, and overall aesthetic as faithfully as possible. For every element in Image 1, find its visual counterpart in Image 2 and apply the identical rendering treatment, texture quality, and artistic finish. Elements without a direct counterpart must be rendered using the closest matching technique from Image 2. The final result must look like it was created by the same artist who created Image 2, but depicting the exact scene from Image 1. Do NOT copy Image 2's composition or layout; only its style.`;

      const openaiResponse = await fetch("https://api.openai.com/v1/responses", {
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
                { type: "input_text", text: prompt },
                { type: "input_image", image_url: targetB64 },
                { type: "input_image", image_url: refB64 },
              ],
            },
          ],
          tools: [{ type: "image_generation", size: imageSize }],
        }),
      });

      if (!openaiResponse.ok) {
        const error = await openaiResponse.text();
        console.error("OpenAI Responses API error:", openaiResponse.status, error);
        throw new Error(`OpenAI Responses API failed: ${openaiResponse.status}`);
      }

      const result = await openaiResponse.json();
      console.log("Responses API output types:", result.output?.map((o: any) => o.type));

      let b64Image: string | null = null;
      for (const item of result.output || []) {
        if (item.type === "image_generation_call" && item.result) {
          b64Image = item.result;
          break;
        }
      }

      if (b64Image) {
        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        generatedBuffer = imageData.buffer;
      } else {
        console.warn("No image_generation_call found in Responses API response, falling back to Edits API");
        console.warn("Output items:", JSON.stringify(result.output?.map((o: any) => ({ type: o.type })) || []));
        // Fall through to Edits API path below by setting generatedBuffer to null
        // We need to use a separate approach: re-invoke without reference
        const inputImageBlob = await fetch(imageUrl.startsWith("data:") ? imageUrl : imageUrl).then((r) => r.blob());
        const formData = new FormData();
        formData.append("model", "gpt-image-1.5");
        formData.append("image", inputImageBlob, "image.png");
        formData.append("prompt", `Apply the exact same visual style, artistic technique, textures, color grading, and overall aesthetic as closely as possible. Maintain the same composition, subjects, poses, and layout. Preserve the overall color palette and mood. Do not add, remove, or reposition any objects. Keep ${aspectRatio} format (${imageSize}).`);
        formData.append("size", imageSize);
        formData.append("n", "1");
        formData.append("input_fidelity", "high");

        const fallbackResp = await fetch("https://api.openai.com/v1/images/edits", {
          method: "POST",
          headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
          body: formData,
        });
        if (!fallbackResp.ok) {
          const errText = await fallbackResp.text();
          throw new Error(`Fallback Edits API failed: ${fallbackResp.status} - ${errText}`);
        }
        const fallbackData = await fallbackResp.json();
        const fb64 = fallbackData?.data?.[0]?.b64_json;
        if (!fb64) throw new Error("Fallback Edits API returned no image");
        const fbImageData = Uint8Array.from(atob(fb64), c => c.charCodeAt(0));
        generatedBuffer = fbImageData.buffer;
      }
    } else {
    // === NORMAL PRESET/CUSTOM STYLING via Edits API ===
      let finalPrompt: string;
      const fidelityInstructions = " Maintain the same composition, subjects, poses, and layout. Preserve the overall color palette and mood. Do not add, remove, or reposition any objects. You may refine textures, enhance details, and elevate the visual quality.";
      const photoFidelityInstructions = " Maintain the same composition, subjects, poses, and layout. Do not add, remove, or reposition any objects. Faithfully respect every prior decision baked into the input image: identical geometry, viewpoint, object placement, color palette, and lighting direction/intensity. You MUST fully commit to photographic realism — no illustration artifacts, no painterly strokes, no flat shading, no cartoon-like rendering.";
      const highResInstructions = " OUTPUT RESOLUTION: render at maximum available resolution and sharpness — a full-resolution, ultra-high-definition, razor-sharp master file suitable for large-format print at 300 DPI. Resolve fine micro-detail everywhere: individual hair strands, fabric threads, surface pores, material grain, small text and edges must all be crisp and clearly defined, never soft, blurry, upscaled, low-resolution, pixelated, or JPEG-compressed. Maintain uniform focus and detail density across the entire frame (except where intentional optical depth-of-field blur applies), with clean anti-aliased edges and no smearing or mushy texture.";


      const presetPrompts: Record<string, string> = {
        "pencil": "Completely re-render this as a museum-quality graphite illustration with precise tonal gradations, micro-detail in hatching, and the subtle texture of archival drawing paper. Every stroke should feel intentional and refined.",
        "ink": "Transform the entire visual style into a professional editorial ink illustration with confident, deliberate linework, rich saturated blacks, and refined crosshatching — as if prepared for a luxury magazine feature or gallery print.",
        "watercolor": "Re-render this as a gallery-quality watercolor painting with luminous transparent washes, masterful wet-on-wet transitions, delicate granulation, and the organic beauty of pigment settling into fine cotton paper.",
        "marker": "Transform this into a high-end concept art marker rendering with saturated, layered tones, precise blending between values, and the polished finish of a professional presentation board for a major studio.",
        "oil-paint": "Completely re-render this as a museum-quality oil painting with visible impasto texture, rich chromatic depth, masterful brush economy, and the luminous glazing technique reminiscent of classical portraiture.",
        "digital-paint": "Transform this into a polished digital illustration with silky-smooth gradients, precise edge control, and the refined finish of a AAA game cinematic or high-end animation keyframe — every surface rendered with intentional detail.",
        "photoreal": "COMPLETELY transform this into a real photograph — not an illustration, not a rendering, but an actual photograph indistinguishable from a photo taken with a high-end DSLR camera. Apply physically accurate lighting with natural light falloff, radiosity, and caustics. Every surface must have real-world material properties: skin with visible pores, peach fuzz, and subsurface scattering; fabrics with real thread texture and weave patterns; metals with accurate reflections and anisotropic highlights; wood with grain and natural imperfections. Add photographic characteristics: natural depth of field with optical bokeh, subtle chromatic aberration at edges, sensor noise/grain consistent with ISO 200-400, natural lens vignetting, and micro-contrast from a real lens. The lighting must create physically correct shadows with soft penumbra, ambient occlusion in crevices, and realistic specular highlights. This must look like it was shot on a Canon EOS R5 or Hasselblad medium-format camera with a prime lens — absolutely zero traces of illustration, digital art, or CGI rendering.",
        "editorial-photo": "Transform this into a stunning high-fashion editorial photograph shot for Vogue or Harper's Bazaar. This must be indistinguishable from a real photograph. Apply dramatic studio lighting with precise highlights and deep shadows, physically accurate light falloff, and real caustics. Use ultra-shallow depth of field with optical bokeh from a real lens. Render with real skin texture (pores, peach fuzz, subsurface scattering), luxurious fabric textures with visible weave, and cinematic color grading. Add real camera characteristics: subtle chromatic aberration, natural sensor grain, lens vignetting, and micro-contrast. The image should feel like it was captured by Mario Testino or Annie Leibovitz with a Hasselblad H6D — razor sharp on the subject, beautifully separated from the background, with rich tonal range. Absolutely zero traces of illustration or digital art.",
      };

      const isPhotoPreset = preset === "photoreal" || preset === "editorial-photo";

      if (customPrompt) {
        const paletteStr = palette ? ` Use colors: ${palette.join(", ")}.` : "";
        finalPrompt = `Completely re-render this image using the visual characteristics of ${customPrompt}.${paletteStr} Elevate the rendering to professional, publication-ready quality with refined detail and polished finish.${fidelityInstructions} Keep the ${aspectRatio} format (${imageSize}).`.slice(0, 1400);
      } else if (preset && presetPrompts[preset]) {
        const fi = isPhotoPreset ? photoFidelityInstructions : fidelityInstructions;
        const hr = isPhotoPreset ? highResInstructions : "";
        finalPrompt = `${presetPrompts[preset]}${fi}${hr} Keep ${aspectRatio} format (${imageSize}).`.slice(0, isPhotoPreset ? 4000 : 1400);

      } else if (preset) {
        finalPrompt = `Completely re-render this image using the visual characteristics of ${preset}. Elevate the rendering to professional, publication-ready quality with refined detail and polished finish.${fidelityInstructions} Keep ${aspectRatio} format (${imageSize}).`.slice(0, 990);
      } else {
        throw new Error("Either preset, customPrompt, or referenceImageUrl must be provided");
      }

      console.log("Prompt length:", finalPrompt.length);

      const inputImageBlob = await fetch(imageUrl).then((r) => r.blob());

      const formData = new FormData();
      formData.append("model", "gpt-image-1.5");
      formData.append("image", inputImageBlob, "image.png");
      formData.append("prompt", finalPrompt);
      formData.append("size", imageSize);
      formData.append("n", "1");
      formData.append("input_fidelity", "high");
      if (isPhotoPreset) formData.append("quality", "high");


      // If mask provided, add it for surgical masked editing
      if (maskUrl) {
        console.log("Fetching mask for masked style edit...");
        const maskRes = await fetch(maskUrl);
        if (maskRes.ok) {
          const maskBlob = await maskRes.blob();
          formData.append("mask", maskBlob, "mask.png");
          console.log("Mask added to style request, size:", maskBlob.size);
        } else {
          console.warn("Failed to fetch mask for style, proceeding without");
        }
      }

      const response = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
        body: formData,
      });

      if (!response.ok) {
        const error = await response.text();
        console.error("OpenAI API error:", response.status, error);
        throw new Error(`OpenAI API error: ${response.status}`);
      }

      const data = await response.json();
      const b64Image = data.data[0].b64_json;
      const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
      generatedBuffer = imageData.buffer;
    }

    const resultBlob = new Blob([new Uint8Array(generatedBuffer)], { type: "image/png" });

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const filename = `mood-${preset || 'custom'}-${Date.now()}-${crypto.randomUUID()}.png`;

    const { error: uploadError } = await supabase.storage
      .from("sketch-images")
      .upload(filename, resultBlob, { contentType: "image/png", cacheControl: "3600" });

    if (uploadError) throw new Error(`Failed to upload: ${uploadError.message}`);

    const { data: { publicUrl } } = supabase.storage
      .from("sketch-images")
      .getPublicUrl(filename);

    console.log("Style applied successfully:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in apply-mood-palette:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Failed to apply style" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
