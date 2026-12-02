# Creo

![Creo compared with one-shot generation. Top: a prompt is rewritten into a long hidden prompt and rendered as a finished photo in one step. Bottom: Creo goes through viewpoint, composition, color, lighting, and style stages, from a line sketch to a rendered room.](docs/teaser.png)

*Current text-to-image systems (top) expand the prompt with unrequested details and render a finished image right away. Creo (bottom) goes from rough sketches to high-resolution images, and the user decides viewpoint, composition, color, lighting, and style at successive stages.*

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
- An OpenAI API key with access to `gpt-image-2.6-flare` and the GPT-4.1/GPT-4o models (see [Models and APIs](#models-and-apis)). The OpenAI account needs API credit; image generation fails with a 429 error without it.
- A Google Gemini API key (from [Google AI Studio](https://aistudio.google.com/apikey)).

## Setup

Run all commands from the root of this repository.

### Where each key goes

Creo uses two kinds of keys, and they go in different places:

| Key | Where it goes |
|---|---|
| Supabase project ID, URL, and publishable (anon) key | `.env` in this repository (step 2) |
| OpenAI and Gemini API keys | Supabase Edge Function secrets (step 4) |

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

   `.env` is listed in `.gitignore`.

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

   In the Supabase dashboard, go to **Edge Functions > Secrets** and add two secrets named exactly `OPENAI_API_KEY` and `GEMINI_API_KEY`. (or run `supabase secrets set OPENAI_API_KEY=... GEMINI_API_KEY=...`) Then deploy:

   ```sh
   supabase functions deploy --use-api
   ```

   `--use-api` bundles the functions on Supabase's servers, so Docker is not needed. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase automatically.

5. Start the development server:

   ```sh
   npm run dev
   ```

   Open [http://localhost:8080](http://localhost:8080).

### Checking that it works

Type a prompt (for example, "a kitten on a rooftop in Paris") and submit it. After a short wait, the Viewpoint stage shows a set of sketches. Pick one and continue through Composition, Color, Lighting, and Style.

If a stage shows an error or never finishes, check the Edge Function logs in the Supabase dashboard under **Edge Functions > (function name) > Logs**.

## Models and APIs

This release uses newer models than the paper's study, because some of the study's models are no longer available. Generated images will differ from those in the paper.

- **Image generation and editing:** OpenAI `gpt-image-2.6-flare`. The paper used `gpt-image-1.5` and, for layer decomposition, `gpt-image-1`; OpenAI has shut down both.
- **Palettes, style suggestions, and lighting:** Google `gemini-flash-latest` and `gemini-flash-lite-latest`. The paper used Gemini 2.5 Flash and Flash-Lite, which new API keys can no longer use.
- **Prompt construction and suggestions:** OpenAI GPT-4.1, GPT-4.1-mini, and GPT-4o, as in the paper. OpenAI plans to shut them down on January 14, 2027.

## Citation

If you use Creo in your research, please cite:

```bibtex
@inproceedings{desimone2027creo,
  author    = {De Simone, Zoe and Boggust, Angie and Durand, Fredo and Wilson, Ashia and Satyanarayan, Arvind},
  title     = {Creo: From One-Shot Image Generation to Progressive, Co-Creative Ideation},
  booktitle = {Proceedings of the 32nd International Conference on Intelligent User Interfaces},
  series    = {IUI '27},
  year      = {2027},
  location  = {Helsinki, Finland},
  publisher = {Association for Computing Machinery},
  address   = {New York, NY, USA},
  isbn      = {979-8-4007-2765-8},
  doi       = {10.1145/3817122.3872915}
}
```

## License

Released under the [MIT License](LICENSE).
