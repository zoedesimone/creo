# Creo

Creo is a multi-stage image generation system for progressive visual ideation. Instead of rendering a fully finished image from a prompt, Creo lets users decide viewpoint, composition, color, lighting, and style in separate stages, working with sketch-like intermediate representations and revising earlier decisions while later ones are re-applied.

This repository accompanies the IUI 2027 paper *Creo: From One-Shot Image Generation to Progressive, Co-Creative Ideation*.

## Structure

- `src/`: React + TypeScript front end (Vite, Tailwind, shadcn/ui).
- `supabase/functions/`: Supabase Edge Functions that call the image and language models for each stage.
- `supabase/migrations/`: creates the `sketch-images` storage bucket used to store generated images.
- `public/examples/`: images for the built-in example workflows.

## Requirements

- Node.js 18+ and npm
- A Supabase project (database, storage, and Edge Functions)
- An OpenAI API key with access to `gpt-image-1.5`, `gpt-image-1`, and the GPT-4.1/GPT-4o models
- A Google Gemini API key (from [Google AI Studio](https://aistudio.google.com/apikey)) with access to Gemini 2.5 Flash and Flash-Lite

## Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create a Supabase project, then copy `.env.example` to `.env` and fill in your project's ID, URL, and anon (publishable) key.

3. Set `project_id` in `supabase/config.toml` to your project ID, then link the project and apply the migration with the Supabase CLI:

   ```sh
   supabase link --project-ref your-supabase-project-id
   supabase db push
   ```

4. Set the Edge Function secrets and deploy the functions:

   ```sh
   supabase secrets set OPENAI_API_KEY=... GEMINI_API_KEY=...
   supabase functions deploy
   ```

   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase automatically.

5. Start the development server:

   ```sh
   npm run dev
   ```

## Notes

- Image generation and editing use the OpenAI API. Style and mood suggestions, palette generation, light detection and estimation, chiaroscuro conversion, and lighting fallbacks use Gemini through Google's OpenAI-compatible endpoint (`generativelanguage.googleapis.com/v1beta/openai/`).
- The `sketch-images` storage bucket is created with public read and write policies so the prototype works without accounts. Tighten these policies before deploying publicly.
- Never commit your `.env` file or API keys. `.env` is listed in `.gitignore`.

## License

Released under the [MIT License](LICENSE).
