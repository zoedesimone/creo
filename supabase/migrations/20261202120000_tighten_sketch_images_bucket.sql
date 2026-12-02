-- Tighten the sketch-images bucket.
--
-- Creo has no user accounts, so the browser uploads images and masks with the
-- public anon key and public read and insert stay open. Two things are closed:
--
-- 1. Overwriting existing files. Neither the browser nor the edge functions
--    overwrite files (edge functions upload with the service-role key, which
--    is not subject to these policies), so the public UPDATE policy is dropped.
-- 2. Arbitrary uploads. The bucket now accepts only PNG, JPEG, and WebP images
--    up to 20 MB. These bucket limits also apply to edge-function uploads,
--    which are all PNG.

DROP POLICY IF EXISTS "Public update access for sketch images" ON storage.objects;

UPDATE storage.buckets
SET file_size_limit = 20971520,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'sketch-images';
