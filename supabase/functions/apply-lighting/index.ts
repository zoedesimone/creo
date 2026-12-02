import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function createOpaqueMask(width: number, height: number): Blob {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrData = new Uint8Array(13);
  const view = new DataView(ihdrData.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;
  
  function createChunk(type: string, data: Uint8Array): Uint8Array {
    const length = data.length;
    const chunk = new Uint8Array(12 + length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, length);
    const typeBytes = new TextEncoder().encode(type);
    chunk.set(typeBytes, 4);
    chunk.set(data, 8);
    const crc = calculateCRC(chunk.slice(4, 8 + length));
    view.setUint32(8 + length, crc);
    return chunk;
  }
  
  function calculateCRC(data: Uint8Array): number {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) {
      crc ^= data[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
      }
    }
    return crc ^ 0xFFFFFFFF;
  }
  
  function zlibCompress(data: Uint8Array): Uint8Array {
    const maxBlockSize = 65535;
    const numBlocks = Math.ceil(data.length / maxBlockSize);
    const compressed: number[] = [0x78, 0x01];
    
    for (let i = 0; i < numBlocks; i++) {
      const start = i * maxBlockSize;
      const end = Math.min(start + maxBlockSize, data.length);
      const blockData = data.slice(start, end);
      const blockSize = blockData.length;
      const isLastBlock = (i === numBlocks - 1) ? 1 : 0;
      
      compressed.push(isLastBlock);
      compressed.push(blockSize & 0xFF);
      compressed.push((blockSize >> 8) & 0xFF);
      compressed.push((~blockSize) & 0xFF);
      compressed.push(((~blockSize) >> 8) & 0xFF);
      
      for (let j = 0; j < blockData.length; j++) {
        compressed.push(blockData[j]);
      }
    }
    
    const adler = adler32(data);
    compressed.push((adler >> 24) & 0xFF);
    compressed.push((adler >> 16) & 0xFF);
    compressed.push((adler >> 8) & 0xFF);
    compressed.push(adler & 0xFF);
    
    return new Uint8Array(compressed);
  }
  
  function adler32(data: Uint8Array): number {
    let a = 1, b = 0;
    for (let i = 0; i < data.length; i++) {
      a = (a + data[i]) % 65521;
      b = (b + a) % 65521;
    }
    return (b << 16) | a;
  }
  
  const bytesPerPixel = 4;
  const scanlineLength = 1 + width * bytesPerPixel;
  const imageDataSize = height * scanlineLength;
  const imageData = new Uint8Array(imageDataSize);
  
  for (let y = 0; y < height; y++) {
    const scanlineStart = y * scanlineLength;
    imageData[scanlineStart] = 0;
    for (let x = 0; x < width; x++) {
      const pixelStart = scanlineStart + 1 + x * bytesPerPixel;
      imageData[pixelStart] = 255;
      imageData[pixelStart + 1] = 255;
      imageData[pixelStart + 2] = 255;
      imageData[pixelStart + 3] = 255;
    }
  }
  
  const compressedData = zlibCompress(imageData);
  const ihdrChunk = createChunk('IHDR', ihdrData);
  const idatChunk = createChunk('IDAT', compressedData);
  const iendChunk = createChunk('IEND', new Uint8Array(0));
  
  const pngSize = signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
  const pngData = new Uint8Array(pngSize);
  let offset = 0;
  
  pngData.set(signature, offset); offset += signature.length;
  pngData.set(ihdrChunk, offset); offset += ihdrChunk.length;
  pngData.set(idatChunk, offset); offset += idatChunk.length;
  pngData.set(iendChunk, offset);
  
  return new Blob([pngData], { type: 'image/png' });
}

function getPositionDescription(x: number, y: number): string {
  const posX = x < 0.33 ? 'left side' : x > 0.66 ? 'right side' : 'center';
  const posY = y < 0.33 ? 'top' : y > 0.66 ? 'bottom' : 'middle';
  return `${posY} ${posX}`;
}

function getDirectionDescription(angle: number): string {
  // Angle is in screen-space: 0°=right, 90°=down, 180°=left, 270°=up (clockwise)
  // The arrow points WHERE the light shines TO, so the prompt describes light coming FROM the source position
  // We describe the direction the light is shining (where the arrow points)
  if (angle >= 337.5 || angle < 22.5) return 'from the left side, shining to the right, casting shadows to the right';
  if (angle >= 22.5 && angle < 67.5) return 'from the upper-left corner, shining down-right, casting shadows down and to the right';
  if (angle >= 67.5 && angle < 112.5) return 'from the top, shining straight down, casting shadows downward';
  if (angle >= 112.5 && angle < 157.5) return 'from the upper-right corner, shining down-left, casting shadows down and to the left';
  if (angle >= 157.5 && angle < 202.5) return 'from the right side, shining to the left, casting shadows to the left';
  if (angle >= 202.5 && angle < 247.5) return 'from the lower-right corner, shining up-left, casting shadows up and to the left';
  if (angle >= 247.5 && angle < 292.5) return 'from the bottom, shining straight up, casting shadows upward';
  return 'from the lower-left corner, shining up-right, casting shadows up and to the right';
}

function getIntensityDescription(intensity: number): string {
  if (intensity > 80) return 'very bright and powerful';
  if (intensity > 60) return 'bright and strong';
  if (intensity > 40) return 'moderate brightness';
  if (intensity > 20) return 'soft and subtle';
  return 'dim and gentle';
}

const BASE_INSTRUCTION = `Add shadows and highlights to this image based on the described light sources. Keep the exact same art style — do NOT make it photorealistic or change the rendering style. Only add cast shadows, core shadows, and specular highlights appropriate to the existing style. CRITICAL COLOR RULE: You MUST preserve ALL existing colors EXACTLY as they are. Do NOT shift, change, or hallucinate any colors. The hue, saturation, and brightness of every colored region must remain faithful to the original — only darken areas in shadow and brighten areas in highlights using the SAME underlying color. Do NOT introduce new colors that are not in the original image. Keep the overall image well-lit. Shadows should add depth and dimension without making the image excessively dark:\n\n`;
const COMPOSITION_PRESERVATION = `\n\nCRITICAL: Do NOT change the art style or make it photorealistic. Keep the same rendering style (sketchy, painterly, flat, etc.) and only add light and shadow effects. Preserve composition and all objects exactly as they are. ABSOLUTELY DO NOT change, shift, or hallucinate any colors — shadows must darken the EXISTING colors, highlights must brighten the EXISTING colors. No new colors should appear.`;
const ASPECT_RATIO_REMINDER = `\n\nCRITICAL: Maintain the exact aspect ratio and format of the original image.`;

interface LightSourceInput {
  lightType: string;
  lightX: number;
  lightY: number;
  angle: number;
  coneAngle: number;
  intensity: number;
}

function describeSingleLight(ls: LightSourceInput): string {
  if (ls.lightType === 'directional') {
    return `DIRECTIONAL LIGHT (like sunlight):\n` +
      `- Light coming ${getDirectionDescription(ls.angle)}\n` +
      `- ${getIntensityDescription(ls.intensity)} illumination\n` +
      `- Cast parallel shadows pointing away from the light source\n` +
      `- Illuminate surfaces facing the light, darken surfaces facing away`;
  }
  if (ls.lightType === 'spot') {
    return `SPOT LIGHT (like a flashlight):\n` +
      `- Flashlight positioned at ${getPositionDescription(ls.lightX, ls.lightY)} of the image\n` +
      `- Light beam pointing ${getDirectionDescription(ls.angle)}\n` +
      `- ${getIntensityDescription(ls.intensity)} beam intensity\n` +
      `- Cone angle of ${ls.coneAngle.toFixed(0)} degrees creating a focused spotlight effect\n` +
      `- Light falls off outside the cone, creating natural shadows`;
  }
  return `POINT LIGHT (like a light bulb):\n` +
    `- Light source positioned at ${getPositionDescription(ls.lightX, ls.lightY)} of the image\n` +
    `- ${getIntensityDescription(ls.intensity)} illumination radiating equally in all directions\n` +
    `- Cast radial shadows emanating from the light position\n` +
    `- Natural light falloff with distance from the source`;
}

function generatePromptForLightingType(
  lightType: string, lightX: number, lightY: number,
  angle: number, coneAngle: number, intensity: number
): string {
  return BASE_INSTRUCTION +
    describeSingleLight({ lightType, lightX, lightY, angle, coneAngle, intensity }) +
    COMPOSITION_PRESERVATION + ASPECT_RATIO_REMINDER;
}

function generateCombinedLightingPrompt(sources: LightSourceInput[]): string {
  const descriptions = sources.map((ls, i) =>
    `LIGHT SOURCE ${i + 1} — ${ls.lightType.toUpperCase()}:\n${describeSingleLight(ls)}`
  ).join('\n\n');
  return BASE_INSTRUCTION + descriptions + COMPOSITION_PRESERVATION + ASPECT_RATIO_REMINDER;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageUrl, lightX, lightY, angle, lightType, coneAngle, intensity, aspectRatio = "square", referenceImageUrl, lightSources: allLightSources, customPrompt, maskUrl } = await req.json();
    console.log('Applying lighting:', { lightX, lightY, angle, lightType, coneAngle, intensity, aspectRatio, hasReference: !!referenceImageUrl, hasCustomPrompt: !!customPrompt });

    // Map aspect ratio to OpenAI image sizes
    const sizeMap = {
      square: "1024x1024",
      widescreen: "1792x1024",
      vertical: "1024x1792",
    };
    const imageSize = sizeMap[aspectRatio as keyof typeof sizeMap] || "1024x1024";
    
    // Extract dimensions from imageSize
    const [width, height] = imageSize.split('x').map(Number);

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Missing required environment variables');
    }

    // Build prompt: use custom prompt if provided, else combined/single light sources
    let prompt: string;
    if (customPrompt) {
      prompt = `Modify the lighting in this image based on this description: ${customPrompt}\n\n` +
        `Keep the exact same art style — do NOT make it photorealistic or change the rendering style. ` +
        `Only modify lighting, shadows, and highlights. Preserve composition, colors, and all objects exactly as they are.` +
        ASPECT_RATIO_REMINDER;
    } else {
      const combinedSources: LightSourceInput[] | undefined = allLightSources && allLightSources.length > 0
        ? allLightSources
        : (lightType ? [{ lightType, lightX, lightY, angle, coneAngle, intensity }] : undefined);

      prompt = combinedSources && combinedSources.length > 1
        ? generateCombinedLightingPrompt(combinedSources)
        : generatePromptForLightingType(
            combinedSources?.[0]?.lightType || lightType,
            combinedSources?.[0]?.lightX ?? lightX,
            combinedSources?.[0]?.lightY ?? lightY,
            combinedSources?.[0]?.angle ?? angle,
            combinedSources?.[0]?.coneAngle ?? coneAngle,
            combinedSources?.[0]?.intensity ?? intensity,
          );
    }

    console.log('Generated prompt:', prompt);

    // === REFERENCE-BASED LIGHTING via Responses API ===
    // When a reference lit image is provided, use it for faithful reproduction
    if (referenceImageUrl && OPENAI_API_KEY) {
      console.log('Using Responses API for reference-based lighting');
      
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

      // Fetch both images
      const srcRes = await fetch(imageUrl);
      if (!srcRes.ok) throw new Error('Failed to fetch input image');
      const srcBuf = await srcRes.arrayBuffer();

      let refBuf: ArrayBuffer;
      if (referenceImageUrl.startsWith("data:")) {
        const b64Part = referenceImageUrl.split(",")[1] || "";
        refBuf = Uint8Array.from(atob(b64Part), c => c.charCodeAt(0)).buffer;
      } else {
        const refRes = await fetch(referenceImageUrl);
        if (!refRes.ok) throw new Error('Failed to fetch reference image');
        refBuf = await refRes.arrayBuffer();
      }

      const srcB64 = `data:image/png;base64,${toBase64(srcBuf)}`;
      const refB64 = `data:image/png;base64,${toBase64(refBuf)}`;

      // Build light description from all light sources for additional context
      let lightDescription = "";
      const sources = allLightSources || [{ lightType, lightX, lightY, angle, coneAngle, intensity }];
      for (const ls of sources) {
        const pos = getPositionDescription(ls.lightX, ls.lightY);
        const dir = getDirectionDescription(ls.angle);
        const intDesc = getIntensityDescription(ls.intensity);
        lightDescription += `- ${ls.lightType} light at ${pos}, ${dir}, ${intDesc}\n`;
      }

      const refPrompt = `You have two images.\n\nImage 1 is the UPDATED VERSION — it may contain compositional changes (new objects, modified shapes, color adjustments) from upstream edits.\n\nImage 2 is the AUTHORITATIVE REFERENCE — it represents the previously established lighting result. Its style, colors, lighting, shadows, highlights, art style, and overall aesthetic are the GOLD STANDARD.\n\nYour task: Reproduce Image 2 as faithfully as possible, but incorporate any compositional or content changes visible in Image 1. Specifically:\n\n1. KEEP FROM IMAGE 2 (reference):\n   - The exact same lighting setup: shadow directions, shadow softness, highlight positions, illumination levels\n   - The exact same color palette and color grading\n   - The exact same art style and rendering technique\n   - The overall mood and atmosphere\n\n2. TAKE FROM IMAGE 1 (updated) ONLY:\n   - Any NEW objects, elements, or shapes that weren't in Image 2\n   - Any MOVED or RESIZED elements\n   - Any compositional changes (layout shifts, added/removed content)\n\n3. FOR CHANGED ELEMENTS: Apply the SAME lighting, color style, and rendering from Image 2 to any new or modified elements from Image 1, so they blend seamlessly.\n\nLighting sources for reference:\n${lightDescription}\n\nThe result should look like Image 2 but updated with any content changes from Image 1, maintaining perfect visual consistency. Do NOT make it photorealistic if Image 2 isn't. Match Image 2's art style exactly.`;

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
                { type: "input_text", text: refPrompt },
                { type: "input_image", image_url: srcB64 },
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
      let b64Image: string | null = null;
      for (const item of result.output || []) {
        if (item.type === "image_generation_call" && item.result) {
          b64Image = item.result;
          break;
        }
      }
      if (!b64Image) {
        console.warn("Responses API returned no image. Output types:", (result.output || []).map((o: any) => o.type));
        console.warn("Falling back to Analyze-then-Apply pattern with reference...");

        // Analyze the reference image's lighting using Vision API
        const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
        let refLightingAnalysis = "";
        if (GEMINI_API_KEY) {
          try {
            const analysisResp = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${GEMINI_API_KEY}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model: "gemini-flash-latest",
                messages: [{
                  role: "user",
                  content: [
                    { type: "text", text: "Describe this image's visual characteristics in detail: 1) Lighting: shadow directions, highlight positions, shadow softness/hardness, illumination levels, warm/cool temperature. 2) Color palette: dominant colors, color grading, saturation levels. 3) Art style: rendering technique, texture quality, level of detail. Be very specific about spatial positions. Reply with ONLY the description." },
                    { type: "image_url", image_url: { url: refB64 } }
                  ]
                }],
              }),
            });
            if (analysisResp.ok) {
              const analysisData = await analysisResp.json();
              refLightingAnalysis = analysisData.choices?.[0]?.message?.content || "";
              console.log("Reference lighting analysis:", refLightingAnalysis.substring(0, 200));
            }
          } catch (analysisErr) {
            console.warn("Failed to analyze reference lighting:", analysisErr);
          }
        }

        // Now use Edits API with the analyzed lighting description
        const analyzedPrompt = refLightingAnalysis
          ? `Reproduce the following visual style, lighting, and colors on this image as faithfully as possible:\n\n${refLightingAnalysis}\n\n` +
            `The image may have compositional changes — keep those changes but apply the described lighting, color palette, and art style exactly. ` +
            `Match the shadow directions, highlight positions, color grading, and rendering technique precisely.` +
            ASPECT_RATIO_REMINDER
          : prompt; // Fall back to the standard light-source-based prompt

        const srcRes2 = await fetch(imageUrl);
        if (!srcRes2.ok) throw new Error('Failed to fetch input image for fallback');
        const imageBlob2 = await srcRes2.blob();

        const form2 = new FormData();
        form2.append('model', 'gpt-image-1.5');
        form2.append('image', new File([imageBlob2], 'input.png', { type: 'image/png' }));
        form2.append('prompt', analyzedPrompt);
        form2.append('size', imageSize);
        form2.append('n', '1');
        form2.append('input_fidelity', 'high');
        form2.append('output_format', 'png');

        const fallbackResp = await fetch('https://api.openai.com/v1/images/edits', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${OPENAI_API_KEY}` },
          body: form2,
        });

        if (!fallbackResp.ok) {
          const errText = await fallbackResp.text();
          console.error("Fallback Edits API error:", fallbackResp.status, errText);
          throw new Error(`Lighting fallback failed: ${fallbackResp.status}`);
        }

        const fallbackData = await fallbackResp.json();
        const fallbackB64 = fallbackData?.data?.[0]?.b64_json as string | undefined;
        if (!fallbackB64) throw new Error('Fallback did not return an image');

        const fallbackImageData = Uint8Array.from(atob(fallbackB64), c => c.charCodeAt(0));
        const supabase2 = createClient(SUPABASE_URL!, SUPABASE_SERVICE_ROLE_KEY!);
        const fileName2 = `lighting-ref-fallback-${Date.now()}.png`;
        const { error: uploadError2 } = await supabase2.storage
          .from('sketch-images')
          .upload(fileName2, fallbackImageData, { contentType: 'image/png', upsert: false });
        if (uploadError2) throw uploadError2;

        const { data: { publicUrl: publicUrl2 } } = supabase2.storage.from('sketch-images').getPublicUrl(fileName2);
        console.log('Lighting applied via Analyze-then-Apply fallback:', publicUrl2);
        return new Response(JSON.stringify({ imageUrl: publicUrl2 }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } else {
        const imageData = Uint8Array.from(atob(b64Image), c => c.charCodeAt(0));
        const supabase = createClient(SUPABASE_URL!, SUPABASE_SERVICE_ROLE_KEY!);
        const fileName = `lighting-ref-${Date.now()}.png`;
        const { error: uploadError } = await supabase.storage
          .from('sketch-images')
          .upload(fileName, imageData, { contentType: 'image/png', upsert: false });
        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage.from('sketch-images').getPublicUrl(fileName);
        console.log('Lighting applied via Responses API:', publicUrl);
        return new Response(JSON.stringify({ imageUrl: publicUrl }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // Try OpenAI first if API key is available with retry logic
    if (OPENAI_API_KEY) {
      console.log('Using OpenAI gpt-image-1 as primary provider');
      let lastOpenAIError: Error | null = null;
      
      // Retry logic for transient OpenAI errors (500s)
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const srcRes = await fetch(imageUrl);
          if (!srcRes.ok) throw new Error('Failed to fetch input image');
          const imageBlob = await srcRes.blob();
          
          console.log('Image blob details:', {
            size: imageBlob.size,
            type: imageBlob.type,
            maxSize: 4 * 1024 * 1024
          });
          
          if (imageBlob.size > 4 * 1024 * 1024) {
            throw new Error('Input image exceeds 4MB limit required by OpenAI.');
          }

          const form = new FormData();
          form.append('model', 'gpt-image-1.5');
          form.append('image', new File([imageBlob], 'input.png', { type: 'image/png' }));
          form.append('prompt', prompt);
          form.append('size', imageSize);
          form.append('n', '1');
          form.append('input_fidelity', 'high');
          form.append('output_format', 'png');
          
          // If mask provided, add it for surgical masked editing
          if (maskUrl) {
            console.log('Fetching mask for masked lighting edit...');
            const maskRes = await fetch(maskUrl);
            if (maskRes.ok) {
              const maskBlob = await maskRes.blob();
              form.append('mask', new File([maskBlob], 'mask.png', { type: 'image/png' }));
              console.log('Mask added to request, size:', maskBlob.size);
            } else {
              console.warn('Failed to fetch mask, proceeding without mask');
            }
          }
          
          console.log(`Sending request to OpenAI (${maskUrl ? 'with mask' : 'no mask'} for lighting):`, {
            model: 'gpt-image-1',
            size: imageSize,
            promptLength: prompt.length,
            imageSize: imageBlob.size,
            hasMask: !!maskUrl
          });

          const oaiResp = await fetch('https://api.openai.com/v1/images/edits', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${OPENAI_API_KEY}` },
            body: form,
          });

          if (!oaiResp.ok) {
            const ot = await oaiResp.text();
            console.error(`OpenAI API error (attempt ${attempt}/2):`, oaiResp.status, ot);
            
            // Check for specific error types
            let errorDetails = ot;
            try {
              const errorJson = JSON.parse(ot);
              errorDetails = JSON.stringify(errorJson, null, 2);
              console.error('Parsed error details:', errorJson);
            } catch {
              console.error('Raw error response:', ot);
            }
            
            // If it's a 400 error, it might be our request format - don't retry
            if (oaiResp.status === 400) {
              throw new Error(`OpenAI rejected the request (400): Check image format or API parameters. ${ot}`);
            }
            
            // Retry on 500 errors (server issues)
            if (oaiResp.status >= 500 && attempt < 2) {
              console.log('Retrying OpenAI request after server error...');
              await new Promise(resolve => setTimeout(resolve, 3000)); // Wait 3 seconds
              lastOpenAIError = new Error(`OpenAI API error: ${oaiResp.status}`);
              continue;
            }
            
            // If 429 (rate limit), provide specific message
            if (oaiResp.status === 429) {
              throw new Error(`OpenAI rate limit exceeded. Please wait a moment and try again.`);
            }
            
            throw new Error(`OpenAI API error: ${oaiResp.status} - ${ot}`);
          }

          const oaiData = await oaiResp.json();
          const b64 = oaiData?.data?.[0]?.b64_json as string | undefined;
          if (!b64) throw new Error('OpenAI did not return an image');
          const imageBuffer = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

          const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
          const fileName = `lighting-${Date.now()}.png`;
          const { error: uploadError } = await supabase.storage
            .from('sketch-images')
            .upload(fileName, imageBuffer, { contentType: 'image/png', upsert: false });
          if (uploadError) throw uploadError;
          
          const { data: { publicUrl } } = supabase.storage.from('sketch-images').getPublicUrl(fileName);
          console.log('Lighting applied successfully via OpenAI:', publicUrl);
          return new Response(JSON.stringify({ imageUrl: publicUrl }), { 
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
          });
        } catch (openaiError) {
          lastOpenAIError = openaiError instanceof Error ? openaiError : new Error(String(openaiError));
          if (attempt === 2) {
            console.error('OpenAI failed after retries, falling back to Gemini:', openaiError);
          }
          // If it's the last attempt, break and fall through to Gemini
          if (attempt === 2) break;
        }
      }
    }

    // No fallback - OpenAI is required
    throw new Error('OpenAI API is not available or failed. Please check your API key and try again.');

  } catch (error) {
    console.error('Error in apply-lighting:', error);
    const message = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
