-- Allow animated GIF assets in LINE Studio sticker packs.
-- Keep the existing public access model and 5 MB upload cap unchanged.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'kuro-store-assets';
