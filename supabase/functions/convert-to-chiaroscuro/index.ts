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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageUrl, aspectRatio = "square" } = await req.json();
    console.log('Converting to chiaroscuro:', imageUrl, 'with aspect ratio:', aspectRatio);

    // Map aspect ratio to image sizes for the AI generation
    const sizeMap = {
      square: { width: 1024, height: 1024 },
      widescreen: { width: 1792, height: 1024 },
      vertical: { width: 1024, height: 1792 },
    };
    const dimensions = sizeMap[aspectRatio as keyof typeof sizeMap] || { width: 1024, height: 1024 };

    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!GEMINI_API_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Missing required environment variables');
    }

    const prompt = `Convert this sketch into a dramatic chiaroscuro study. Add strong directional lighting from the upper-left at 45 degrees. Create deep shadows and bright highlights to define form and volume. Use only black, white, and grayscale tones. Maintain crisp edges and preserve the original composition. Add dimensional shading that clearly separates light and shadow planes. Make it look like a professional value study with strong contrast. CRITICAL: Maintain the exact ${aspectRatio} format with ${dimensions.width}x${dimensions.height} dimensions.`;

    const aiResp = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GEMINI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gemini-flash-latest',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        modalities: ['image', 'text'],
      }),
    });

    if (!aiResp.ok) {
      const t = await aiResp.text();
      console.error('AI gateway error:', aiResp.status, t);
      if (aiResp.status === 429) throw new Error('Rate limit exceeded. Please wait a few seconds and try again.');
      if (aiResp.status === 402) throw new Error('AI credits exhausted. Please add credits to continue.');

      const isRegionBlocked = t.includes('Image generation is not available in your country') || t.includes('FAILED_PRECONDITION') || t.includes('Google AI Studio');
      if (aiResp.status === 400 && isRegionBlocked) {
        const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
        if (!OPENAI_API_KEY) {
          throw new Error('Image generation provider is restricted in your region. Add an OPENAI_API_KEY in Backend → Secrets to enable the OpenAI fallback.');
        }

        // Fetch input image
        const srcRes = await fetch(imageUrl);
        if (!srcRes.ok) throw new Error('Failed to fetch input image for fallback');
        const imageBlob = await srcRes.blob();
        if (imageBlob.type !== 'image/png') {
          console.warn('OpenAI fallback expects PNG. Received:', imageBlob.type);
        }
        if (imageBlob.size > 4 * 1024 * 1024) {
          throw new Error('Input image exceeds 4MB limit required by OpenAI fallback.');
        }

        const imageSize = `${dimensions.width}x${dimensions.height}`;
        const form = new FormData();
        form.append('model', 'gpt-image-1.5');
        form.append('prompt', prompt);
        form.append('image', new File([imageBlob], 'input.png', { type: 'image/png' }));
        form.append('size', imageSize);
        form.append('input_fidelity', 'high');
        form.append('output_format', 'png');

        const oaiResp = await fetch('https://api.openai.com/v1/images/edits', {
          method: 'POST',
          headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
          body: form,
        });

        if (!oaiResp.ok) {
          const ot = await oaiResp.text();
          console.error('OpenAI images/edits error:', oaiResp.status, ot);
          throw new Error(`OpenAI API error: ${oaiResp.status} ${ot}`);
        }

        const oaiData = await oaiResp.json();
        const b64 = oaiData?.data?.[0]?.b64_json as string | undefined;
        if (!b64) throw new Error('OpenAI did not return an image');
        const imageBuffer = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
        const fileName = `chiaroscuro-${Date.now()}.png`;
        const { error: uploadError } = await supabase.storage
          .from('sketch-images')
          .upload(fileName, imageBuffer, { contentType: 'image/png', upsert: false });
        if (uploadError) throw uploadError;
        const { data: { publicUrl } } = supabase.storage.from('sketch-images').getPublicUrl(fileName);
        console.log('Chiaroscuro created via OpenAI fallback:', publicUrl);
        return new Response(JSON.stringify({ imageUrl: publicUrl }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      throw new Error(`AI gateway error: ${aiResp.status} ${t}`);
    }

    const aiData = await aiResp.json();
    // Extract an image URL or data URL from possible response shapes
    let dataUrl: string | undefined = (
      aiData?.choices?.[0]?.message?.images?.[0]?.image_url?.url ||
      aiData?.choices?.[0]?.message?.content?.match(/data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+/i)?.[0] ||
      aiData?.image?.url
    );
    if (!dataUrl) {
      console.error('Unexpected AI response shape (first 500 chars):', JSON.stringify(aiData).slice(0, 500));
      throw new Error('AI did not return an image');
    }
    let imageBuffer: Uint8Array;
    if (dataUrl.startsWith('http')) {
      const imgRes = await fetch(dataUrl);
      if (!imgRes.ok) throw new Error('Failed to fetch generated image');
      imageBuffer = new Uint8Array(await imgRes.arrayBuffer());
    } else {
      const base64Image = dataUrl.startsWith('data:') ? dataUrl.split(',')[1] : dataUrl;
      imageBuffer = Uint8Array.from(atob(base64Image), (c) => c.charCodeAt(0));
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    
    const fileName = `chiaroscuro-${Date.now()}.png`;
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('sketch-images')
      .upload(fileName, imageBuffer, {
        contentType: 'image/png',
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage
      .from('sketch-images')
      .getPublicUrl(fileName);

    console.log('Chiaroscuro created successfully:', publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: publicUrl }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in convert-to-chiaroscuro:', error);
    const message = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
