/** Photo/document picking with client-side resize. Limits match the storage buckets (lib/onboarding/validation.ts). */
import * as DocumentPicker from 'expo-document-picker';
import { pickImages } from '../../lib/media';
import { checkUpload } from '../../lib/onboarding/validation';

export interface PickedFile {
  uri: string;
  mimeType: string;
  size: number | null;
  name?: string;
}

/** Camera or gallery; square crop for avatars. Returns null when cancelled; throws a user-facing message on errors. */
export async function pickPhoto(kind: 'avatar' | 'portfolio', source: 'camera' | 'library'): Promise<PickedFile | null> {
  const res = await pickImages({
    source,
    square: kind === 'avatar',
    maxEdge: kind === 'avatar' ? 512 : 1280,
    quality: kind === 'avatar' ? 0.75 : 0.7,
    permissionMessage: source === 'camera' ? 'Allow camera access in Settings, or choose a photo from your gallery.' : undefined,
  });
  if ('cancelled' in res) return null;
  if ('error' in res) throw new Error(res.error);
  const asset = res.assets[0];
  if (!asset) return null;
  const file: PickedFile = { uri: asset.uri, mimeType: asset.mimeType, size: asset.fileSize };
  const problem = checkUpload(kind, file.mimeType, file.size);
  if (problem) throw new Error(problem);
  return file;
}

export async function pickDocument(): Promise<PickedFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false });
  const asset = res.canceled ? null : res.assets[0];
  if (!asset) return null;
  const mimeType = asset.mimeType ?? (asset.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
  const problem = checkUpload('document', mimeType, asset.size ?? null);
  if (problem) throw new Error(problem);
  return { uri: asset.uri, mimeType, size: asset.size ?? null, name: asset.name };
}
