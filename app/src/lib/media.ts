/** Shared photo picking (standard §2.6): permission, cancel, and a re-encoded JPEG capped to a long edge. */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export interface PickedImage {
  uri: string;
  width: number;
  height: number;
  mimeType: string;
  fileSize: number | null;
  base64?: string;
}

export type PickImagesResult =
  | { assets: PickedImage[] }
  | { cancelled: true }
  | { error: string; denied?: boolean };

export interface PickImagesOptions {
  source: 'library' | 'camera';
  /** Maximum number of photos (library only). */
  max?: number;
  /** JPEG compression, 0–1. */
  quality?: number;
  /** Longest edge in pixels; larger photos are scaled down, smaller ones are never upscaled. */
  maxEdge?: number;
  base64?: boolean;
  /** Square crop (single photo only). */
  square?: boolean;
  /** Overrides the default denied-permission message. */
  permissionMessage?: string;
}

const DENIED_MESSAGE = {
  library: 'Allow photo access in Settings to add photos.',
  camera: 'Allow camera access in Settings to take photos.',
} as const;

async function processAsset(asset: ImagePicker.ImagePickerAsset, maxEdge: number, quality: number, base64: boolean): Promise<PickedImage> {
  const { width: w, height: h } = asset;
  const needsResize = !w || !h || Math.max(w, h) > maxEdge;
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (needsResize) ctx.resize(w && h && w < h ? { height: maxEdge } : { width: maxEdge });
  const image = await (await ctx.renderAsync()).saveAsync({ compress: quality, format: SaveFormat.JPEG, base64 });
  let fileSize: number | null = null;
  try {
    fileSize = (await (await fetch(image.uri)).blob()).size;
  } catch {
    fileSize = null;
  }
  return { uri: image.uri, width: image.width, height: image.height, mimeType: 'image/jpeg', fileSize, base64: image.base64 };
}

/** Camera or gallery. Returns `cancelled`, `error` (with `denied` for permission refusals), or the processed assets. */
export async function pickImages(opts: PickImagesOptions): Promise<PickImagesResult> {
  const { source, max = 1, quality = 0.7, maxEdge = 1600, base64 = false, square = false, permissionMessage } = opts;
  const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { error: permissionMessage ?? DENIED_MESSAGE[source], denied: true };

  const multiple = source === 'library' && max > 1;
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    allowsEditing: square && !multiple,
    aspect: square && !multiple ? [1, 1] : undefined,
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? max : undefined,
  };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || res.assets.length === 0) return { cancelled: true };

  try {
    const assets: PickedImage[] = [];
    for (const asset of res.assets.slice(0, max)) assets.push(await processAsset(asset, maxEdge, quality, base64));
    return { assets };
  } catch {
    return { error: 'Could not read that photo. Please try another.' };
  }
}
