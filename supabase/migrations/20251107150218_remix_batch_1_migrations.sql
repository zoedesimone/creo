
-- Migration: 20251014205042
-- Create storage bucket for sketch images
INSERT INTO storage.buckets (id, name, public)
VALUES ('sketch-images', 'sketch-images', true);

-- Create RLS policies for the sketch-images bucket
CREATE POLICY "Public read access for sketch images"
ON storage.objects FOR SELECT
USING (bucket_id = 'sketch-images');

CREATE POLICY "Public insert access for sketch images"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'sketch-images');

CREATE POLICY "Public update access for sketch images"
ON storage.objects FOR UPDATE
USING (bucket_id = 'sketch-images');
