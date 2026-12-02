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
    const { imageUrl, maskUrl, prompt, aspectRatio = "square", referenceImageUrl, maskRegionMeta } = await req.json();
    
    const sizeMap = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio as keyof typeof sizeMap] || "1024x1024";
    
    console.log("Original prompt:", prompt);
    console.log("Has reference image:", !!referenceImageUrl);
    console.log("Aspect ratio:", aspectRatio, "Size:", imageSize);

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

    let b64Image: string;

    if (referenceImageUrl) {
      // === TWO-STEP REFERENCE-BASED REFINEMENT ===
      // Step 1: Analyze the refined reference with GPT-4o Vision
      // Step 2: Apply described elements to the new layout via Edits API

      // Download reference image and convert to base64 for vision
      const refResp = await fetch(referenceImageUrl);
      if (!refResp.ok) throw new Error("Failed to download reference image");
      const refBuffer = await refResp.arrayBuffer();
      const refBytes = new Uint8Array(refBuffer);
      let refBase64 = "";
      const chunk = 8192;
      for (let i = 0; i < refBytes.length; i += chunk) {
        refBase64 += String.fromCharCode(...refBytes.subarray(i, i + chunk));
      }
      refBase64 = btoa(refBase64);

      console.log("Step 1: Analyzing reference image for added elements with GPT-4o...");

      const visionResponse = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o",
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Analyze this sketch and list every added element beyond the base subject (accessories, clothing, props, weapons, background additions, headwear, capes, scarves, jewelry, objects, etc.). For each element, describe: what it is, where it is on the subject, and any style details. Be specific and concise. Format as a compact list.`
                },
                {
                  type: "image_url",
                  image_url: { url: `data:image/png;base64,${refBase64}` }
                }
              ]
            }
          ],
          max_tokens: 400,
        }),
      });

      if (!visionResponse.ok) {
        const err = await visionResponse.text();
        console.error("Vision API error:", visionResponse.status, err);
        throw new Error(`Vision API failed: ${visionResponse.status}`);
      }

      const visionResult = await visionResponse.json();
      const elementList = visionResult.choices?.[0]?.message?.content || "";
      console.log("Element list from vision:", elementList);

      // Step 2: Apply elements to the new layout image
      const editPrompt = `Add these elements to this sketch: ${elementList}. Keep the EXACT same art style as the input image — match its line weight, rendering style, and medium. The output MUST be a black and white line drawing / sketch — use only black or dark grey lines on a white background. Do NOT add any color, shading, gradients, or photorealistic rendering. Do NOT change the pose, position, proportions, or layout of the subject. Adapt placement of the elements to fit the subject's pose naturally.`;

      // Download only the target layout image
      const imgResp = await fetch(imageUrl);
      if (!imgResp.ok) throw new Error("Failed to download input image");
      const inputImageBlob = await imgResp.blob();

      const formData = new FormData();
      formData.append("model", "gpt-image-1.5");
      formData.append("image", new Blob([inputImageBlob], { type: "image/png" }), "image.png");
      formData.append("prompt", editPrompt);
      formData.append("size", imageSize);
      formData.append("n", "1");
      formData.append("input_fidelity", "high");
      formData.append("output_format", "png");

      console.log("Step 2: Applying elements with Edits API, prompt:", editPrompt);

      const editResponse = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
        body: formData,
      });

      if (!editResponse.ok) {
        const error = await editResponse.text();
        console.error("OpenAI edit API error:", editResponse.status, error);
        throw new Error(`OpenAI edit API error: ${editResponse.status}`);
      }

      const editData = await editResponse.json();
      b64Image = editData.data[0].b64_json;
    } else {
      // Standard mask-based edit
      console.log("Prompt:", prompt);
      console.log("Has mask:", !!maskUrl);

      const imgResp = await fetch(imageUrl);
      if (!imgResp.ok) throw new Error("Failed to download input image");
      const inputImageBlob = await imgResp.blob();

      // Vision pre-analysis: describe style and scene so the edit blends
      let styleContext = "";
      if (maskUrl) {
        try {
          const imgBuffer = await inputImageBlob.arrayBuffer();
          const imgBytes = new Uint8Array(imgBuffer);
          let imgBase64 = "";
          const chunk = 8192;
          for (let i = 0; i < imgBytes.length; i += chunk) {
            imgBase64 += String.fromCharCode(...imgBytes.subarray(i, i + chunk));
          }
          imgBase64 = btoa(imgBase64);

          console.log("Analyzing image style/scene with GPT-4o Vision...");
          const visionResp = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${OPENAI_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "gpt-4o",
              messages: [{
                role: "user",
                content: [
                  { type: "text", text: "In 2-3 sentences describe: 1) the art style (medium, line weight, color palette), 2) the point of view / camera angle (e.g. top-down, eye-level, isometric, bird's-eye), and 3) what the scene depicts and how elements are composed spatially." },
                  { type: "image_url", image_url: { url: `data:image/png;base64,${imgBase64}` } }
                ]
              }],
              max_tokens: 200,
            }),
          });

          if (visionResp.ok) {
            const visionData = await visionResp.json();
            styleContext = visionData.choices?.[0]?.message?.content || "";
            console.log("Style context:", styleContext);
          } else {
            console.warn("Vision analysis failed, proceeding without context");
          }
        } catch (e) {
          console.warn("Vision pre-analysis error:", e);
        }
      }

      const formData = new FormData();
      formData.append("model", "gpt-image-1.5");
      // Re-fetch image since we consumed the blob for vision
      const imgResp2 = await fetch(imageUrl);
      if (!imgResp2.ok) throw new Error("Failed to re-download input image");
      const inputImageBlob2 = await imgResp2.blob();
      formData.append("image", inputImageBlob2, "image.png");

      // If mask is provided, download and append it so OpenAI knows WHERE to edit
      if (maskUrl) {
        const maskResp = await fetch(maskUrl);
        if (!maskResp.ok) {
          console.warn("Failed to download mask, proceeding without it");
        } else {
          const maskBlob = await maskResp.blob();
          formData.append("mask", new Blob([maskBlob], { type: "image/png" }), "mask.png");
          console.log("Mask appended to request");
        }
      }

      // Detect additive prompts that need containment
      const additivePattern = /\b(add|insert|place|put|create|draw|include|introduce|bring|spawn)\b/i;
      const isAdditivePrompt = additivePattern.test(prompt);

      // Detect color/material change prompts that need strict geometry preservation
      const colorChangePattern = /\b(color|colour|recolor|paint|tint|dye|shade|hue|make\s+it\s+\w+|change\s+.*(?:to|into)\s+\w+|turn\s+.*\w+|green|red|blue|yellow|orange|purple|pink|brown|black|white|grey|gray|wooden|leather|fabric|velvet|metal)\b/i;
      const isColorChangePrompt = colorChangePattern.test(prompt) && !isAdditivePrompt;

      let editPromptText: string;

      if (maskUrl && isAdditivePrompt) {
        // === DEDICATED ADDITIVE PATH ===
        // Relaxed prompt that prioritizes VISIBLE object addition over preservation
        const regionHint = maskRegionMeta
          ? `Place the object in the ${maskRegionMeta.regionLabel} area of the image (bounding box: x=${maskRegionMeta.bbox.x}, y=${maskRegionMeta.bbox.y}, w=${maskRegionMeta.bbox.w}, h=${maskRegionMeta.bbox.h}). The editable region covers ~${maskRegionMeta.areaRatio}% of the canvas.`
          : "";
        const styleHint = styleContext ? `Art style context: ${styleContext}` : "";
        editPromptText = `${styleHint} ${prompt}. The new object MUST be clearly visible and prominent within the masked region — it should be the most obvious change in the result. ${regionHint} Match the art style of the surrounding image. CRITICAL: Render the new object from the SAME camera angle and perspective as the existing scene (e.g. if the scene is top-down/bird's-eye, draw the object as seen from above; if axonometric, match the same isometric angle). The object must not look out of place in terms of viewpoint. Keep everything outside the masked area unchanged. The added object should be well-sized relative to the edit region (fill at least 30-60% of the mask area).`;
        console.log("Using DEDICATED ADDITIVE prompt path");
      } else if (maskUrl && isColorChangePrompt && styleContext) {
        editPromptText = `${styleContext} In the masked region, ${prompt}. Keep the sketch lines, outlines, and all geometry completely unchanged. Only modify the color/fill — treat this like coloring a coloring book where the lines must stay exactly as they are.`;
      } else if (maskUrl && isColorChangePrompt) {
        editPromptText = `In the masked region, ${prompt}. Keep the sketch lines, outlines, and all geometry completely unchanged. Only modify the color/fill — treat this like coloring a coloring book where the lines must stay exactly as they are.`;
      } else if (maskUrl && styleContext) {
        editPromptText = `${styleContext} In the masked region, ${prompt}. Match the exact art style — same line weight, rendering, and medium. Blend seamlessly with surrounding elements. Extend elements naturally beyond the mask edge if needed for a complete, grounded appearance.`;
      } else if (maskUrl) {
        editPromptText = "Apply the following edit specifically to the masked/highlighted region of the image: " + prompt + " Do NOT change composition, pose, proportions, or spatial arrangement outside the masked area.";
      } else {
        editPromptText = prompt + " Do NOT change composition, pose, proportions, or spatial arrangement.";
      }
      
      console.log("Is additive prompt:", isAdditivePrompt, "Is color change prompt:", isColorChangePrompt);

      // Shared mask hardening for NON-additive edits only (additive path handles its own constraints)
      if (maskUrl && !isAdditivePrompt) {
        editPromptText += ` IMPORTANT: Preserve the existing background within the masked region. Do NOT fill unused masked area with solid black, dark, or any uniform color. Only render the intended new content; leave all other masked pixels visually consistent with their surroundings.`
        console.log("Added mask hardening rules (non-additive)");
      }
      formData.append("prompt", editPromptText);
      formData.append("size", imageSize);
      formData.append("n", "1");
      formData.append("input_fidelity", "high");
      formData.append("output_format", "png");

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
      b64Image = data.data[0].b64_json;
    }

    // Upload edited image to storage
    const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
    const editedImageBlob = new Blob([imageData], { type: "image/png" });
    const filename = `edited-${Date.now()}-${crypto.randomUUID()}.png`;

    const { error: uploadError } = await supabase.storage
      .from("sketch-images")
      .upload(filename, editedImageBlob, {
        contentType: "image/png",
        cacheControl: "3600",
      });

    if (uploadError) {
      console.error("Storage upload error:", uploadError);
      throw new Error(`Failed to upload edited image: ${uploadError.message}`);
    }

    const { data: { publicUrl } } = supabase.storage
      .from("sketch-images")
      .getPublicUrl(filename);

    console.log("Image edited and uploaded successfully:", publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in edit-image:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to edit image";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
