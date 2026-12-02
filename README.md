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
- The [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) (`brew install supabase/tap/supabase` on macOS). The commands below are for CLI v3.
- An OpenAI API key with access to `gpt-image-2.6-flare` and the GPT-4.1/GPT-4o models. The OpenAI account needs API credit; image generation fails with a 429 error without it.
  - The study in the paper used `gpt-image-1.5` and `gpt-image-1`, which OpenAI shut down in 2026, so this release uses `gpt-image-2.6-flare`. Results will differ from the paper's figures.
  - OpenAI plans to shut down GPT-4.1, GPT-4.1-mini, and GPT-4o on January 14, 2027. After that, replace them in `supabase/functions/` with current models.
- A Google Gemini API key (from [Google AI Studio](https://aistudio.google.com/apikey)). Creo uses the `gemini-flash-latest` and `gemini-flash-lite-latest` aliases, which point to Google's current Flash models. The study in the paper used Gemini 2.5 Flash, which Google no longer offers to new API keys.

## Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create a Supabase project, then copy `.env.example` to `.env` and fill in your project's ID, URL, and publishable (anon) key from the project's settings. Do not use the secret or service-role key here.

3. Log in, link the project, and apply the migrations, which create the `sketch-images` storage bucket:

   ```sh
   supabase login
   supabase link --project-ref your-supabase-project-id
   supabase db push --remote
   ```

4. Set the Edge Function secrets (or add them in the Supabase dashboard under Edge Functions > Secrets) and deploy the functions. `--use-api` bundles the functions on Supabase's servers, so Docker is not needed:

   ```sh
   supabase secrets set OPENAI_API_KEY=... GEMINI_API_KEY=...
   supabase functions deploy --use-api
   ```

   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase automatically.

5. Start the development server:

   ```sh
   npm run dev
   ```

## Notes

- Image generation and editing use the OpenAI API. Style and mood suggestions, palette generation, light detection and estimation, chiaroscuro conversion, and lighting fallbacks use Gemini through Google's OpenAI-compatible endpoint (`generativelanguage.googleapis.com/v1beta/openai/`).
- Creo has no user accounts. The Edge Functions accept unauthenticated calls (`verify_jwt = false` in `supabase/config.toml`), so anyone who has your deployment's URL can run them and use your OpenAI and Gemini credits. Add authentication before deploying publicly.
- The `sketch-images` storage bucket allows public reads and uploads, since the browser uploads images and masks without signing in. Files cannot be overwritten, and uploads are limited to PNG, JPEG, and WebP images up to 20 MB.
- Never commit your `.env` file or API keys. `.env` is listed in `.gitignore`.

## License

Released under the [MIT License](LICENSE).
