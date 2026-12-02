import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageUrl } = await req.json();
    if (!imageUrl) throw new Error('imageUrl is required');

    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
    if (!GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured');

    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GEMINI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gemini-flash-latest',
        messages: [
          {
            role: 'system',
            content: 'You are an expert at analyzing images to detect light-emitting objects and potential light sources. Analyze the image and identify all objects that emit or could emit light.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Analyze this image and detect all light-emitting objects or potential light sources. Look for: windows, lamps, ceiling lights, candles, fireplaces, screens/monitors, neon signs, lanterns, torches, streetlights, or any other light-emitting object. For each one, provide its type, a short label, a brief description, and approximate normalized coordinates (0-1) of its center position in the image.',
              },
              {
                type: 'image_url',
                image_url: { url: imageUrl },
              },
            ],
          },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'report_light_sources',
              description: 'Report all detected light-emitting objects in the image.',
              parameters: {
                type: 'object',
                properties: {
                  objects: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        type: {
                          type: 'string',
                          enum: ['window', 'lamp', 'ceiling_light', 'candle', 'fireplace', 'screen', 'neon', 'lantern', 'other'],
                          description: 'The type of light source',
                        },
                        label: {
                          type: 'string',
                          description: 'Short descriptive label, e.g. "Large window" or "Table lamp"',
                        },
                        description: {
                          type: 'string',
                          description: 'Brief description of the light source and its potential lighting effect',
                        },
                        approxX: {
                          type: 'number',
                          description: 'Approximate horizontal center position (0=left, 1=right)',
                        },
                        approxY: {
                          type: 'number',
                          description: 'Approximate vertical center position (0=top, 1=bottom)',
                        },
                      },
                      required: ['type', 'label', 'description', 'approxX', 'approxY'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['objects'],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: { type: 'function', function: { name: 'report_light_sources' } },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: 'Rate limit exceeded, please try again later.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: 'Payment required.' }), {
          status: 402,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const t = await response.text();
      console.error('AI gateway error:', response.status, t);
      throw new Error(`AI gateway error: ${response.status}`);
    }

    const result = await response.json();
    console.log('AI response:', JSON.stringify(result));

    // Extract tool call arguments
    let objects: any[] = [];
    const toolCall = result.choices?.[0]?.message?.tool_calls?.[0];
    if (toolCall?.function?.arguments) {
      const parsed = JSON.parse(toolCall.function.arguments);
      objects = parsed.objects || [];
    }

    return new Response(JSON.stringify({ objects }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('detect-scene-lights error:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
