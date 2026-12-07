import { setPerfClientEfficiencyEnabledForTests } from '../../../lib/perfClientEfficiency';
import { CATALOGUE_CACHE_TTL_MS, clearCatalogueCache, loadCatalogueCached } from '../catalogueCache';
import type { Catalogue } from '../model';

const catalogue = (name: string) => ({ categories: [{ id: name, name }] }) as unknown as Catalogue;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('loadCatalogueCached', () => {
  beforeEach(() => {
    clearCatalogueCache();
    setPerfClientEfficiencyEnabledForTests(true);
  });

  afterAll(() => {
    setPerfClientEfficiencyEnabledForTests(true);
  });

  it('reuses a fresh cached catalogue for the same city', async () => {
    const load = jest.fn().mockResolvedValue(catalogue('a'));
    await loadCatalogueCached('Vijayawada', load);
    const second = await loadCatalogueCached('Vijayawada', load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(second).toEqual(catalogue('a'));
  });

  it('reloads once the TTL has expired', async () => {
    const load = jest.fn().mockResolvedValue(catalogue('a'));
    let now = 1_000;
    await loadCatalogueCached('Vijayawada', load, () => now);
    now += CATALOGUE_CACHE_TTL_MS - 1;
    await loadCatalogueCached('Vijayawada', load, () => now);
    expect(load).toHaveBeenCalledTimes(1);
    now += 2;
    await loadCatalogueCached('Vijayawada', load, () => now);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const pending = deferred<Catalogue>();
    const load = jest.fn().mockReturnValue(pending.promise);
    const first = loadCatalogueCached('Vijayawada', load);
    const second = loadCatalogueCached('Vijayawada', load);
    pending.resolve(catalogue('a'));
    await expect(Promise.all([first, second])).resolves.toEqual([catalogue('a'), catalogue('a')]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps separate entries per city', async () => {
    const load = jest.fn().mockImplementation(async () => catalogue('x'));
    await loadCatalogueCached('Vijayawada', load);
    await loadCatalogueCached('Hyderabad', load);
    await loadCatalogueCached('Hyderabad', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed load', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(catalogue('a'));
    await expect(loadCatalogueCached('Vijayawada', load)).rejects.toThrow('network down');
    await expect(loadCatalogueCached('Vijayawada', load)).resolves.toEqual(catalogue('a'));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops cached entries on clear so the next call reloads', async () => {
    const load = jest.fn().mockResolvedValue(catalogue('a'));
    await loadCatalogueCached('Vijayawada', load);
    clearCatalogueCache();
    await loadCatalogueCached('Vijayawada', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not store a result that was in flight when the cache was cleared', async () => {
    const pending = deferred<Catalogue>();
    const load = jest.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(catalogue('b'));
    const inFlight = loadCatalogueCached('Vijayawada', load);
    clearCatalogueCache();
    pending.resolve(catalogue('a'));
    await inFlight;
    await expect(loadCatalogueCached('Vijayawada', load)).resolves.toEqual(catalogue('b'));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads directly on every call when the kill switch is OFF', async () => {
    setPerfClientEfficiencyEnabledForTests(false);
    const load = jest.fn().mockResolvedValue(catalogue('a'));
    await loadCatalogueCached('Vijayawada', load);
    await loadCatalogueCached('Vijayawada', load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
