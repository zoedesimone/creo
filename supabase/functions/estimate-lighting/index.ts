import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageUrl } = await req.json();
    if (!imageUrl) throw new Error("imageUrl is required");

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    // Convert image to base64 if it's a URL
    let imageInput: string;
    if (imageUrl.startsWith("data:")) {
      imageInput = imageUrl;
    } else {
      const imgResp = await fetch(imageUrl);
      if (!imgResp.ok) throw new Error("Failed to fetch image");
      const imgBuf = await imgResp.arrayBuffer();
      const bytes = new Uint8Array(imgBuf);
      let binary = "";
      const chunkSize = 8192;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
        binary += String.fromCharCode(...chunk);
      }
      imageInput = `data:image/png;base64,${btoa(binary)}`;
    }

    console.log("Estimating light sources from image...");

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GEMINI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gemini-flash-latest",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Analyze the lighting in this image. Identify each distinct light source and estimate its properties. Return a JSON array of light sources.

For each light source, provide:
- "lightType": one of "directional", "point", or "spot"
- "lightX": horizontal position as 0-1 fraction (0=left, 1=right). For directional lights, use the side the light comes FROM.
- "lightY": vertical position as 0-1 fraction (0=top, 1=bottom). For directional lights, use the side the light comes FROM.
- "angle": direction the light shines in degrees (0=right, 90=down, 180=left, 270=up, clockwise). This is where the light shines TO, not where it comes from.
- "intensity": brightness from 0-100
- "coneAngle": for spot lights only, beam width in degrees (10-90). Use 30 for non-spot lights.
- "description": brief text describing this light (e.g. "warm sunlight from upper left")

Respond with ONLY a valid JSON array, no markdown, no explanation. Example:
[{"lightType":"directional","lightX":0.2,"lightY":0.2,"angle":135,"intensity":75,"coneAngle":30,"description":"warm sunlight from upper-left"}]`
              },
              {
                type: "image_url",
                image_url: { url: imageInput }
              }
            ]
          }
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("AI gateway error:", response.status, errText);
      throw new Error(`AI gateway error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";
    console.log("Raw AI response:", content);

    // Parse JSON from the response, stripping any markdown fences
    let jsonStr = content.trim();
    if (jsonStr.startsWith("```")) {
      jsonStr = jsonStr.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    }

    let lightSources;
    try {
      lightSources = JSON.parse(jsonStr);
    } catch (e) {
      console.error("Failed to parse light sources JSON:", jsonStr);
      // Return a sensible default
      lightSources = [
        { lightType: "directional", lightX: 0.3, lightY: 0.2, angle: 135, intensity: 60, coneAngle: 30, description: "primary light from upper-left" }
      ];
    }

    // Normalize and add IDs
    const normalized = (Array.isArray(lightSources) ? lightSources : [lightSources]).map(
      (ls: any, i: number) => ({
        id: String(i + 1),
        name: ls.description || `Light ${i + 1}`,
        lightType: ls.lightType || "directional",
        lightX: Math.max(0, Math.min(1, Number(ls.lightX) || 0.5)),
        lightY: Math.max(0, Math.min(1, Number(ls.lightY) || 0.5)),
        angle: Number(ls.angle) || 135,
        intensity: Math.max(0, Math.min(100, Number(ls.intensity) || 60)),
        coneAngle: Number(ls.coneAngle) || 30,
      })
    );

    console.log("Estimated light sources:", JSON.stringify(normalized));

    return new Response(
      JSON.stringify({ lightSources: normalized }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in estimate-lighting:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Failed to estimate lighting" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
