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

Run all commands from the root of this repository.

### Where each key goes

Creo uses two kinds of keys, and they go in different places:

| Key | Where it goes | Visible in the browser? |
|---|---|---|
| Supabase project ID, URL, and publishable (anon) key | `.env` in this repository (step 2) | Yes. Vite includes every `VITE_` variable in the front-end code, so these must be public keys only. |
| OpenAI and Gemini API keys | Supabase Edge Function secrets (step 4) | No. Only the Edge Functions can read them. |

Never put the OpenAI key, the Gemini key, the Supabase secret key, the service-role key, or the database password in `.env`. Anything in `.env` is shipped to every visitor's browser.

### Steps

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create a project at [supabase.com](https://supabase.com/dashboard) (the free plan is enough). Write down the database password you choose; step 3 asks for it. Then create your `.env` file from the template:

   ```sh
   cp .env.example .env
   ```

   Fill in the three values. In the Supabase dashboard, open your project and click **Connect** (or go to **Project Settings > API Keys** and **Project Settings > General**):

   ```sh
   VITE_SUPABASE_PROJECT_ID="abcdefghijklmnopqrst"                 # Project ID (also called the project ref)
   VITE_SUPABASE_URL="https://abcdefghijklmnopqrst.supabase.co"   # Project URL
   VITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."            # Publishable key, or the legacy "anon public" key
   ```

   `.env` is listed in `.gitignore`, so git does not track it. Do not rename it to a name that is not ignored, and do not remove that rule.

3. Log in to Supabase, link this repository to your project, and apply the migrations, which create the `sketch-images` storage bucket:

   ```sh
   supabase login
   supabase link --project-ref your-supabase-project-id
   supabase db push --remote
   ```

   `supabase login` opens a browser window to sign in. `supabase link` asks for the database password from step 2; if you have lost it, reset it under **Project Settings > Database**.

4. Add your API keys as Edge Function secrets, then deploy the functions.

   - OpenAI key: create one at [platform.openai.com/api-keys](https://platform.openai.com/api-keys). The account needs API credit (see Requirements).
   - Gemini key: create one at [Google AI Studio](https://aistudio.google.com/apikey).

   In the Supabase dashboard, go to **Edge Functions > Secrets** and add two secrets named exactly `OPENAI_API_KEY` and `GEMINI_API_KEY`. (You can also run `supabase secrets set OPENAI_API_KEY=... GEMINI_API_KEY=...`, but that saves the keys in your shell history.) Then deploy:

   ```sh
   supabase functions deploy --use-api
   ```

   `--use-api` bundles the functions on Supabase's servers, so Docker is not needed. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase automatically; do not add them yourself.

5. Start the development server:

   ```sh
   npm run dev
   ```

   Open [http://localhost:8080](http://localhost:8080).

### Checking that it works

Type a prompt (for example, "a kitten on a rooftop in Paris") and submit it. After a short wait, the Viewpoint stage shows a set of sketches. Pick one and continue through Composition, Color, Lighting, and Style.

If a stage shows an error or never finishes:

- Check the Edge Function logs in the Supabase dashboard under **Edge Functions > (function name) > Logs**, or run `supabase logs --remote --service functions`.
- A 429 error from OpenAI means the account has no API credit. A 401 error means a key is wrong or the secret name is misspelled.
- If the browser console shows that Supabase requests fail, check the three values in `.env` and restart `npm run dev`. Vite reads `.env` only at startup.
- A 503 error from Gemini means its servers are busy. Try again; color palettes fall back to defaults when this happens.

### Before you commit or share

- Run `git status` and make sure `.env` is not listed.
- Do not paste API keys into issues, screenshots, or code. If a key leaks, revoke it at the provider and create a new one.

## Notes

- Image generation and editing use the OpenAI API. Style and mood suggestions, palette generation, light detection and estimation, chiaroscuro conversion, and lighting fallbacks use Gemini through Google's OpenAI-compatible endpoint (`generativelanguage.googleapis.com/v1beta/openai/`).
- Creo has no user accounts. The Edge Functions accept unauthenticated calls (`verify_jwt = false` in `supabase/config.toml`), so anyone who has your deployment's URL can run them and use your OpenAI and Gemini credits. Add authentication before deploying publicly.
- The `sketch-images` storage bucket allows public reads and uploads, since the browser uploads images and masks without signing in. Files cannot be overwritten, and uploads are limited to PNG, JPEG, and WebP images up to 20 MB.

## License

Released under the [MIT License](LICENSE).
