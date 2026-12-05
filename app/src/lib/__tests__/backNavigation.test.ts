import { dismissToOr, goBackOr } from '../backNavigation';

const makeNav = (canGoBack: boolean) => ({ back: jest.fn(), canGoBack: jest.fn(() => canGoBack), dismissTo: jest.fn(), replace: jest.fn() });

describe('UX-NAV-002 back fallbacks', () => {
  it('goBackOr keeps history navigation and replaces with the parent when there is none', () => {
    const withHistory = makeNav(true);
    goBackOr(withHistory, '/sports');
    expect(withHistory.back).toHaveBeenCalledTimes(1);
    expect(withHistory.replace).not.toHaveBeenCalled();

    const deepLink = makeNav(false);
    goBackOr(deepLink, '/sports');
    expect(deepLink.back).not.toHaveBeenCalled();
    expect(deepLink.replace).toHaveBeenCalledWith('/sports');
  });

  it('dismissToOr dismisses to the target with history and replaces without it', () => {
    const withHistory = makeNav(true);
    dismissToOr(withHistory, '/account');
    expect(withHistory.dismissTo).toHaveBeenCalledWith('/account');
    expect(withHistory.replace).not.toHaveBeenCalled();

    const deepLink = makeNav(false);
    dismissToOr(deepLink, '/account');
    expect(deepLink.dismissTo).not.toHaveBeenCalled();
    expect(deepLink.replace).toHaveBeenCalledWith('/account');
  });
});
