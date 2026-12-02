# Creo

Creo is a multi-stage image generation system for progressive visual ideation. Instead of rendering a fully finished image from a prompt, Creo lets users decide viewpoint, composition, color, lighting, and style in separate stages, working with sketch-like intermediate representations and revising earlier decisions while later ones are re-applied.

This repository accompanies the IUI 2027 paper *Creo: From One-Shot Image Generation to Progressive, Co-Creative Ideation*.

## Model updates since the study

Some models used in the paper's study have since been deprecated or shut down by their providers, so this release calls newer models. The prompts and the stage logic are unchanged, but generated images will differ from those in the paper.

| Used for | Model in the study | Model in this release | Reason |
|---|---|---|---|
| Image generation and editing (all stages) | `gpt-image-1.5` | `gpt-image-2.6-flare` | OpenAI shut down `gpt-image-1.5` on December 1, 2026. |
| Layer decomposition (start from an image) | `gpt-image-1` | `gpt-image-2.6-flare` | OpenAI shut down `gpt-image-1` in October 2026. |
| Palettes, style suggestions, light detection and estimation | Gemini 2.5 Flash and Flash-Lite | `gemini-flash-latest` and `gemini-flash-lite-latest` | Google no longer offers the 2.5 models to new API keys. The aliases always point to Google's current Flash models. |
| Prompt construction, refinement suggestions, color autocomplete | GPT-4.1, GPT-4.1-mini, GPT-4o | Unchanged | Still available, but OpenAI plans to shut them down on January 14, 2027. After that, replace them in `supabase/functions/` with current models. |

The `gpt-image-2.6` models do not accept the `input_fidelity` parameter, so it was removed from the image requests.

## Structure

- `src/`: React + TypeScript front end (Vite, Tailwind, shadcn/ui).
- `supabase/functions/`: Supabase Edge Functions that call the image and language models for each stage.
- `supabase/migrations/`: creates the `sketch-images` storage bucket used to store generated images.
- `public/examples/`: images for the built-in example workflows.

## Requirements

- Node.js 18+ and npm
- A Supabase project (database, storage, and Edge Functions)
- The [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) (`brew install supabase/tap/supabase` on macOS). The commands below are for CLI v3.
- An OpenAI API key with access to `gpt-image-2.6-flare` and the GPT-4.1/GPT-4o models (see [Model updates since the study](#model-updates-since-the-study)). The OpenAI account needs API credit; image generation fails with a 429 error without it.
- A Google Gemini API key (from [Google AI Studio](https://aistudio.google.com/apikey)).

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
