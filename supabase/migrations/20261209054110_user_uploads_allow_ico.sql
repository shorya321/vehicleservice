-- The admin favicon picker offers ICO (image/x-icon, image/vnd.microsoft.icon) and the
-- upload action accepts it, but the user-uploads bucket refused both types, so every
-- .ico favicon upload failed. Allow the two ICO types; the rest of the list is unchanged.
UPDATE storage.buckets
   SET allowed_mime_types = ARRAY[
     'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
     'image/x-icon', 'image/vnd.microsoft.icon'
   ]
 WHERE id = 'user-uploads';
