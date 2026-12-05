import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, InlineAlert, Text } from '../../components/ui';
import { setCategoryImage } from '../../lib/adminApi';
import { CATEGORY_IMAGE_BUCKET, categoryImageUrl, validateCategoryImage } from '../../lib/categoryImage';
import { useTheme } from '../../theme';

/** Admin preview and upload of a category photo (1:1 row crop and 4:3 tile crop). Rendered only with `category_images` on. */
export function AdminCategoryImageCard({
  categoryId,
  slug,
  imagePath,
  onSaved,
}: {
  categoryId: string;
  slug: string;
  imagePath: string | null | undefined;
  onSaved: () => void;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const uri = localUri ?? categoryImageUrl(imagePath);

  const pick = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
      const selection = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1 });
      if (selection.canceled) return;
      const asset = selection.assets[0];
      if (!asset?.uri) throw new Error('No image was selected.');
      const body = await (await fetch(asset.uri)).arrayBuffer();
      const check = validateCategoryImage({ mimeType: asset.mimeType, size: body.byteLength });
      if (!check.ok) throw new Error(check.error);
      const path = `categories/${slug}.${check.ext}`;
      const { supabase } = require('../../lib/supabase') as typeof import('../../lib/supabase');
      const { error: uploadError } = await supabase.storage
        .from(CATEGORY_IMAGE_BUCKET)
        .upload(path, body, { contentType: check.contentType, upsert: true });
      if (uploadError) throw new Error(uploadError.message);
      await setCategoryImage(categoryId, path);
      setLocalUri(asset.uri);
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The image could not be uploaded.');
    } finally {
      setBusy(false);
    }
  };

  const crop = (aspectRatio: number, width: number, label: string) => (
    <View style={{ gap: t.spacing.xs }}>
      <View
        accessibilityLabel={label}
        style={{ width, aspectRatio, borderRadius: t.radii.md, backgroundColor: t.colors.primarySoft, overflow: 'hidden' }}
      >
        {uri ? <PreviewImage uri={uri} /> : null}
      </View>
      <Text variant="caption" color="muted">{label}</Text>
    </View>
  );

  return (
    <Card gap={t.spacing.md}>
      <Text variant="title3">Image</Text>
      <View style={{ flexDirection: 'row', gap: t.spacing.lg, alignItems: 'flex-end' }}>
        {crop(1, 96, 'Row 1:1')}
        {crop(4 / 3, 128, 'Tile 4:3')}
      </View>
      <Text variant="caption" color="muted">WebP or JPEG, at most 200 KB. Keep the subject in the centre of the frame.</Text>
      {error ? <InlineAlert tone="danger" message={error} /> : null}
      <Button title={uri ? 'Replace image' : 'Upload image'} variant="outline" loading={busy} onPress={() => void pick()} />
    </Card>
  );
}

function PreviewImage({ uri }: { uri: string }) {
  const { Image } = require('expo-image') as typeof import('expo-image');
  return (
    <Image
      source={{ uri }}
      contentFit="cover"
      cachePolicy="none"
      accessible={false}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}
