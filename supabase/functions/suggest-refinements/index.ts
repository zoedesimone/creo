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
    const { imageUrl, maskUrl, originalPrompt, hasMask } = await req.json();
    console.log("Generating refinement suggestions for prompt:", originalPrompt, "hasMask:", hasMask);

    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is not configured");
    }

    // Fetch image and convert to base64 to avoid OpenAI URL download issues
    async function toBase64DataUrl(url: string): Promise<string> {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      // Chunked base64 encoding to avoid stack overflow
      let binary = "";
      const chunkSize = 8192;
      for (let i = 0; i < buf.length; i += chunkSize) {
        const chunk = buf.subarray(i, Math.min(i + chunkSize, buf.length));
        binary += String.fromCharCode(...chunk);
      }
      const b64 = btoa(binary);
      // Always use image/png to avoid OpenAI rejecting non-image MIME types
      // (e.g. when fetching from preview domains that return text/html)
      return `data:image/png;base64,${b64}`;
    }

    const srcUrl = hasMask ? maskUrl : imageUrl;
    const base64Url = await toBase64DataUrl(srcUrl);

    const systemPrompt = hasMask
      ? `You are a creative director helping users refine specific parts of their images. The user has painted a BLUE OVERLAY on the region they want to change. 

CRITICAL RULES:
- ONLY suggest changes for what is physically visible INSIDE the blue-painted area
- First, describe to yourself what specific body part, object, or element the blue area covers
- ALL suggestions must be things that would physically fit within and make sense for that specific area
- Do NOT suggest changes to parts of the subject outside the blue area
- Be hyper-specific: "add a scar across the forehead" not "add facial accessories"
- Category names should describe what's IN the blue area, not general themes`
      : `You are a creative director helping users refine their images. The user wants suggestions for creative edits to ANY part of their image.

RULES:
- Analyze the entire image and identify distinct elements/regions
- Suggest creative, impactful changes organized by the element they affect
- Category names should reference specific elements in the image (e.g. "Dog's Face", "Background", "Tail")
- Be specific and concrete with suggestions
- Think about: adding elements, changing textures, modifying expressions, altering composition, adding effects`;

    const userText = hasMask
      ? `Original prompt: "${originalPrompt}"

In the image below, I've painted a BLUE SEMI-TRANSPARENT OVERLAY on the exact region I want to edit. The blue-tinted area is the ONLY part I want to change.

Step 1: Identify precisely what is inside the blue-tinted area
Step 2: Suggest 3-5 categories with 2-3 specific ideas each that ONLY affect what's inside that blue area

Requirements:
- Category names must reference the actual content in the blue area
- Each suggestion must be a concrete, specific edit that fits within the blue region's boundaries
- Do NOT suggest anything that extends beyond the blue area`
      : `Original prompt: "${originalPrompt}"

Analyze this image and suggest creative edits I could make to different parts of it.

Suggest 3-5 categories (each named after a specific element in the image) with 2-3 concrete suggestions each.

Requirements:
- Category names must reference specific elements visible in the image
- Each suggestion must be specific and actionable
- Cover different parts of the image (foreground, subject details, background, etc.)`;

    const imageContent = [
      { type: "text", text: userText },
      { type: "image_url", image_url: { url: base64Url, detail: "high" } }
    ];

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: imageContent }
        ],
        tools: [{
          type: "function",
          function: {
            name: "provide_refinement_suggestions",
            description: "Provide structured refinement suggestions for the masked image area",
            parameters: {
              type: "object",
              properties: {
                categories: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string", description: "Category name describing what type of change (e.g., 'Objects on table', 'Person actions', 'Decorations')" },
                      suggestions: {
                        type: "array",
                        items: { type: "string" },
                        description: "Specific, concrete suggestions that only affect the masked region"
                      }
                    },
                    required: ["name", "suggestions"]
                  }
                }
              },
              required: ["categories"]
            }
          }
        }],
        tool_choice: { type: "function", function: { name: "provide_refinement_suggestions" } },
        max_tokens: 1000
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.error("OpenAI API error:", response.status, error);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    const toolCall = data.choices[0].message.tool_calls?.[0];
    const suggestions = JSON.parse(toolCall.function.arguments);

    console.log("Suggestions generated successfully");

    return new Response(
      JSON.stringify(suggestions),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in suggest-refinements:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate suggestions";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
