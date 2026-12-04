const legacyFlags = () => ({ oorva_brand: false, oorva_external_brand: false });

/** @returns {Promise<{flags: {oorva_brand: boolean, oorva_external_brand: boolean}, warning: boolean}>} */
export async function resolveCheckoutBrand({ fetch: fetchImpl, pageUrl, verifyUrl, timeoutMs = 1200 }) {
  const controller = new AbortController();
  let timer;
  try {
    const resolve = async () => {
      const page = new URL(pageUrl);
      if (page.protocol !== 'https:' && !(page.protocol === 'http:' && (page.hostname === 'localhost' || page.hostname === '127.0.0.1'))) throw new Error('page');
      const configUrl = new URL('./public-config.json', page);
      if (configUrl.origin !== page.origin) throw new Error('origin');
      const configResponse = await fetchImpl(configUrl.href, {
        mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: controller.signal,
      });
      if (!configResponse.ok || controller.signal.aborted) throw new Error('config');
      const config = await configResponse.json();
      if (controller.signal.aborted || !config || typeof config !== 'object' || Array.isArray(config) ||
          Object.keys(config).length !== 1 || typeof config.supabaseOrigin !== 'string') throw new Error('config');
      const project = new URL(config.supabaseOrigin);
      if (project.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(project.hostname) ||
          project.origin !== config.supabaseOrigin || project.username || project.password ||
          project.pathname !== '/' || project.search || project.hash ||
          verifyUrl !== `${project.origin}/functions/v1/verify-payment`) throw new Error('project');
      const response = await fetchImpl(`${project.origin}/functions/v1/verify-payment`, {
        method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: controller.signal,
      });
      if (!response.ok || controller.signal.aborted || !/\bno-store\b/i.test(response.headers.get('cache-control') || '')) throw new Error('flags');
      const flags = await response.json();
      if (controller.signal.aborted || !flags || typeof flags !== 'object' || Array.isArray(flags) ||
          Object.keys(flags).length !== 2 || typeof flags.oorva_brand !== 'boolean' ||
          typeof flags.oorva_external_brand !== 'boolean') throw new Error('flags');
      return { flags: { oorva_brand: flags.oorva_brand, oorva_external_brand: flags.oorva_external_brand }, warning: false };
    };
    return await Promise.race([
      resolve(),
      new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs);
      }),
    ]);
  } catch {
    return { flags: legacyFlags(), warning: true };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
  }
}

export function startCheckoutBrand(options) {
  let active = true;
  let generation = 0;
  let expiry;
  const validForMs = options.validForMs ?? 30000;
  const refreshMs = options.refreshMs ?? 15000;
  const refresh = async () => {
    const current = ++generation;
    const expiresAt = Date.now() + validForMs;
    const result = await resolveCheckoutBrand(options);
    if (!active || current !== generation) return;
    if (expiry !== undefined) clearTimeout(expiry);
    if (Date.now() >= expiresAt) {
      options.onChange(legacyFlags(), 0);
      options.onWarning();
      return;
    }
    options.onChange(result.flags, expiresAt);
    if (result.warning) options.onWarning();
    if (result.flags.oorva_brand && result.flags.oorva_external_brand) {
      expiry = setTimeout(() => {
        if (!active) return;
        options.onChange(legacyFlags(), 0);
        options.onWarning();
      }, Math.max(0, expiresAt - Date.now()));
    }
  };
  void refresh();
  const interval = setInterval(() => { void refresh(); }, refreshMs);
  return () => {
    active = false;
    generation++;
    clearInterval(interval);
    if (expiry !== undefined) clearTimeout(expiry);
  };
}

export function checkoutBrandDisplay(rawDescription, flags, testMode = false) {
  const gatewayDescription = (rawDescription || 'QuickServe payment').slice(0, 80);
  const enabled = flags?.oorva_brand === true && flags?.oorva_external_brand === true;
  const generated = /^Nearo · (QS-[A-Z0-9]{1,8}) · (Visit fee|Approved add-on|Job payment)$/.exec(gatewayDescription);
  const displayDescription = !enabled ? gatewayDescription
    : !rawDescription ? 'Oorva payment — Your world, closer.'
    : generated ? `Oorva · ${generated[1]} · ${generated[2]} — Your world, closer.`
    : gatewayDescription;
  return {
    gatewayDescription,
    displayDescription: displayDescription + (testMode ? ' · test mode' : ''),
    title: enabled ? 'Oorva · Secure payment · Your world, closer.' : 'QuickServe · Secure payment',
    heading: enabled ? 'Oorva — Your world, closer.' : 'QuickServe',
    badge: enabled
      ? 'Payments are processed by Razorpay. Oorva never sees your card or UPI PIN. Your world, closer.'
      : 'Payments are processed by Razorpay. QuickServe never sees your card or UPI PIN.',
    invalid: enabled
      ? 'This payment link is invalid. Go back to Oorva and tap Pay again. Your world, closer.'
      : 'This payment link is invalid. Go back to QuickServe and tap Pay again.',
  };
}
