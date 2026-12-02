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
    const { imageUrl, originalPrompt } = await req.json();
    
    if (!imageUrl) {
      throw new Error("Image URL is required");
    }

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY not configured");
    }

    // Fetch image and convert to base64 to avoid download issues
    async function toBase64DataUrl(url: string): Promise<string> {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      let binary = "";
      const chunkSize = 8192;
      for (let i = 0; i < buf.length; i += chunkSize) {
        const chunk = buf.subarray(i, Math.min(i + chunkSize, buf.length));
        binary += String.fromCharCode(...chunk);
      }
      const b64 = btoa(binary);
      const contentType = res.headers.get("content-type") || "image/png";
      return `data:${contentType};base64,${b64}`;
    }

    const base64Url = await toBase64DataUrl(imageUrl);
    console.log("Generating mood suggestions, image fetched and encoded");

    // Call Gemini with vision to analyze the image and suggest moods
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GEMINI_API_KEY}`,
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
                text: `Analyze this sketch image${originalPrompt ? ` (original prompt: "${originalPrompt}")` : ''} and suggest 4 distinct and creative mood & color palette combinations that would enhance it.

For each mood suggestion, provide:
1. A short creative name (2-4 words)
2. A brief description (1 sentence)
3. An array of 4 hex color codes that represent the palette

Make the suggestions diverse and interesting - think about different times of day, emotional tones, art styles, and atmospheres that would work well with this image.

Respond with ONLY a valid JSON object in this exact format, no other text:
{
  "moods": [
    {
      "id": "kebab-case-name",
      "label": "Creative Name",
      "description": "Brief description",
      "colors": ["#XXXXXX", "#XXXXXX", "#XXXXXX", "#XXXXXX"]
    }
  ]
}`
              },
              {
                type: "image_url",
                image_url: {
                  url: base64Url
                }
              }
            ]
          }
        ]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Gemini API error:", response.status, errorText);
      throw new Error(`AI service error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (!content) {
      throw new Error("No content in AI response");
    }

    console.log("AI response:", content);

    // Strip markdown code fences if present
    let cleanContent = content.trim();
    if (cleanContent.startsWith("```json")) {
      cleanContent = cleanContent.slice(7); // Remove ```json
    } else if (cleanContent.startsWith("```")) {
      cleanContent = cleanContent.slice(3); // Remove ```
    }
    if (cleanContent.endsWith("```")) {
      cleanContent = cleanContent.slice(0, -3); // Remove trailing ```
    }
    cleanContent = cleanContent.trim();

    console.log("Cleaned content:", cleanContent);

    // Parse the JSON response
    let moodSuggestions;
    try {
      moodSuggestions = JSON.parse(cleanContent);
    } catch (parseError) {
      console.error("Failed to parse AI response:", cleanContent);
      throw new Error("Failed to parse mood suggestions from AI");
    }

    if (!moodSuggestions.moods || !Array.isArray(moodSuggestions.moods)) {
      throw new Error("Invalid mood suggestions format");
    }

    console.log("Generated mood suggestions:", moodSuggestions.moods.length);

    return new Response(
      JSON.stringify({ moods: moodSuggestions.moods }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (error) {
    console.error("Error in suggest-moods:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
