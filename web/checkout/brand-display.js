// Pure display projection only. The checkout must not use it until an authoritative flag source is bound.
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
