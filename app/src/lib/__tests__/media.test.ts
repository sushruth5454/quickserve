import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator } from 'expo-image-manipulator';
import { pickImages } from '../media';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('expo-image-manipulator', () => {
  const resize = jest.fn();
  const manipulate = jest.fn(() => ({
    resize,
    renderAsync: async () => ({
      saveAsync: async () => ({ uri: 'file:///out.jpg', width: 800, height: 600, base64: 'AAAA' }),
    }),
  }));
  return { ImageManipulator: { manipulate }, SaveFormat: { JPEG: 'jpeg' } };
});

const picker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const manipulate = ImageManipulator.manipulate as jest.Mock;

const asset = (width: number, height: number) => ({ uri: 'file:///in.jpg', width, height, mimeType: 'image/png' });

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn(async () => ({ blob: async () => ({ size: 1234 }) })) as unknown as typeof fetch;
  picker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true } as never);
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
});

describe('pickImages', () => {
  it('returns an error flagged as denied when library permission is refused', async () => {
    picker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false } as never);
    const res = await pickImages({ source: 'library' });
    expect(res).toEqual({ error: 'Allow photo access in Settings to add photos.', denied: true });
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  it('uses the camera message and permission when the camera is refused', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false } as never);
    const res = await pickImages({ source: 'camera' });
    expect(res).toEqual({ error: 'Allow camera access in Settings to take photos.', denied: true });
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('returns cancelled when the picker is dismissed', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: null } as never);
    expect(await pickImages({ source: 'library' })).toEqual({ cancelled: true });
  });

  it('does not resize a photo whose long edge is within maxEdge', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [asset(1200, 900)] } as never);
    const res = await pickImages({ source: 'library', maxEdge: 1600 });
    expect(manipulate).toHaveBeenCalledWith('file:///in.jpg');
    const ctx = manipulate.mock.results[0]!.value;
    expect(ctx.resize).not.toHaveBeenCalled();
    expect(res).toEqual({
      assets: [{ uri: 'file:///out.jpg', width: 800, height: 600, mimeType: 'image/jpeg', fileSize: 1234, base64: 'AAAA' }],
    });
  });

  it('scales down a photo whose long edge exceeds maxEdge', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [asset(4000, 3000)] } as never);
    await pickImages({ source: 'library', maxEdge: 1600 });
    expect(manipulate.mock.results[0]!.value.resize).toHaveBeenCalledWith({ width: 1600 });
  });

  it('caps the height for portrait photos', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [asset(3000, 4000)] } as never);
    await pickImages({ source: 'library', maxEdge: 1280 });
    expect(manipulate.mock.results[0]!.value.resize).toHaveBeenCalledWith({ height: 1280 });
  });
});
