import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { thumbnailUrl, refinementUrl, colorUrl, lightingUrl, aspectRatio, originalPrompt } = await req.json();
    const openAIApiKey = Deno.env.get('OPENAI_API_KEY');

    if (!openAIApiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    if (!thumbnailUrl || !refinementUrl || !colorUrl || !lightingUrl) {
      throw new Error('All four stage images are required');
    }

    console.log('Starting composite generation with images:', {
      thumbnailUrl: thumbnailUrl.substring(0, 50),
      refinementUrl: refinementUrl.substring(0, 50),
      colorUrl: colorUrl.substring(0, 50),
      lightingUrl: lightingUrl.substring(0, 50)
    });

    // Step 1: Analyze all four images to synthesize a comprehensive prompt
    console.log('Step 1: Analyzing images with GPT-4o...');
    const analysisResponse = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openAIApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [
          {
            role: 'system',
            content: 'You are an expert art director. Analyze these 4 images from different creative stages and synthesize a comprehensive prompt for final high-res generation.'
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Original concept: "${originalPrompt}"\n\nAnalyze these 4 stage images and create a detailed prompt that combines:\n1. THUMBNAILING (composition, layout, viewpoint)\n2. REFINEMENT (details, textures, added elements)\n3. COLOR (color palette, painted areas)\n4. LIGHTING (light direction, intensity, shadows, contrast)\n\nCreate a cohesive prompt under 900 chars that captures all aspects for final high-res generation.`
              },
              { type: 'image_url', image_url: { url: thumbnailUrl } },
              { type: 'image_url', image_url: { url: refinementUrl } },
              { type: 'image_url', image_url: { url: colorUrl } },
              { type: 'image_url', image_url: { url: lightingUrl } }
            ]
          }
        ],
        max_tokens: 500,
      }),
    });

    if (!analysisResponse.ok) {
      const errorText = await analysisResponse.text();
      console.error('OpenAI analysis error:', analysisResponse.status, errorText);
      throw new Error(`OpenAI analysis failed: ${analysisResponse.status} - ${errorText}`);
    }

    const analysisData = await analysisResponse.json();
    const synthesizedPrompt = analysisData.choices[0].message.content;
    console.log('Synthesized prompt:', synthesizedPrompt);

    // Step 2: Generate high-res composite using gpt-image-1
    console.log('Step 2: Generating high-res composite with gpt-image-1...');
    
    // Fetch the color image and convert to PNG with alpha channel
    const colorImageResponse = await fetch(colorUrl);
    const colorImageBlob = await colorImageResponse.blob();
    const colorImageBuffer = await colorImageBlob.arrayBuffer();
    
    // Determine size based on aspect ratio
    const sizeMap: Record<string, string> = {
      'square': '1024x1024',
      'widescreen': '1792x1024',
      'vertical': '1024x1792'
    };
    const size = sizeMap[aspectRatio || 'square'] || '1024x1024';

    // Aspect ratio reminder for prompt
    const aspectRatioReminder = aspectRatio === 'widescreen' ? ' Generate in 16:9 widescreen aspect ratio.' :
                                 aspectRatio === 'vertical' ? ' Generate in 9:16 vertical aspect ratio.' :
                                 ' Generate in 1:1 square aspect ratio.';

    const finalPrompt = synthesizedPrompt + aspectRatioReminder;
    console.log('Final prompt:', finalPrompt);

    // Create form data for image edit
    const formData = new FormData();
    formData.append('image', new Blob([colorImageBuffer], { type: 'image/png' }), 'color.png');
    formData.append('prompt', finalPrompt + ' Do NOT change composition, layout, or spatial arrangement.');
    formData.append('model', 'gpt-image-1.5');
    formData.append('size', size);
    formData.append('quality', 'high');
    formData.append('input_fidelity', 'high');
    formData.append('output_format', 'png');

    const generateResponse = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openAIApiKey}`,
      },
      body: formData,
    });

    if (!generateResponse.ok) {
      const errorText = await generateResponse.text();
      console.error('OpenAI generation error:', generateResponse.status, errorText);
      throw new Error(`OpenAI generation failed: ${generateResponse.status} - ${errorText}`);
    }

    const generateData = await generateResponse.json();
    const base64Image = generateData.data[0].b64_json;
    
    if (!base64Image) {
      throw new Error('No image data returned from OpenAI');
    }

    console.log('High-res composite generated, uploading to storage...');

    // Upload to Supabase Storage
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const imageBuffer = Uint8Array.from(atob(base64Image), c => c.charCodeAt(0));
    const fileName = `composite-${Date.now()}.png`;

    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('sketch-images')
      .upload(fileName, imageBuffer, {
        contentType: 'image/png',
        upsert: false
      });

    if (uploadError) {
      console.error('Upload error:', uploadError);
      throw new Error(`Failed to upload image: ${uploadError.message}`);
    }

    const { data: urlData } = supabase.storage
      .from('sketch-images')
      .getPublicUrl(fileName);

    console.log('Composite uploaded successfully:', urlData.publicUrl);

    return new Response(
      JSON.stringify({ imageUrl: urlData.publicUrl }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('Error in combine-stylistic-explorations:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
