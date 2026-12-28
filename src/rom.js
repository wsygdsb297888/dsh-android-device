/**
 * ROM / vendor capability profile.
 *
 * Android exposes the same adb shell surface almost everywhere; what differs is
 * how a vendor implements a few features (dark mode, rotation, focus dumps) and
 * where it stores its own toggles. Instead of hardcoding per-brand branches, we
 * detect the vendor once and let the strategy chains in `service.js` pick an
 * order and verify what actually worked.
 */

/** Vendor-specific properties read in the same `getprop` batch as device info. */
export const ROM_PROPS = Object.freeze([
  'ro.product.manufacturer',
  'ro.product.brand',
  'ro.miui.ui.version.name',
  'ro.mi.os.version.name',
  'ro.build.version.emui',
  'ro.oplus.version',
  'ro.vivo.os.version',
  'ro.build.version.oneui',
]);

const trim = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Parse raw vendor properties into a display label plus hints the strategy
 * chains can use. Pure function so every ROM family is unit-testable without a
 * device.
 *
 * @param {{manufacturer?: string, brand?: string, miui?: string, hyperos?: string,
 *          emui?: string, oplus?: string, vivo?: string, oneui?: string}} props
 * @returns {{manufacturer: string, brand: string, romLabel: string,
 *            family: 'miui'|'hyperos'|'emui'|'coloros'|'originos'|'oneui'|'aosp',
 *            prefersVendorDarkKeys: boolean}}
 */
export function parseRomProfile(props = {}) {
  const manufacturer = trim(props.manufacturer);
  const brand = trim(props.brand);
  const miui = trim(props.miui);
  const hyperos = trim(props.hyperos);
  const emui = trim(props.emui);
  const oplus = trim(props.oplus);
  const vivo = trim(props.vivo);
  const oneui = trim(props.oneui);

  let family = 'aosp';
  let romLabel = 'AOSP';
  if (hyperos) {
    family = 'hyperos';
    romLabel = `HyperOS ${hyperos}`;
  } else if (miui) {
    family = 'miui';
    romLabel = `MIUI ${miui}`;
  } else if (emui) {
    family = 'emui';
    romLabel = `EMUI ${emui}`;
  } else if (oplus) {
    family = 'coloros';
    romLabel = `ColorOS ${oplus}`;
  } else if (vivo) {
    family = 'originos';
    romLabel = `OriginOS ${vivo}`;
  } else if (oneui) {
    family = 'oneui';
    romLabel = `One UI ${oneui}`;
  } else if (manufacturer) {
    romLabel = `${manufacturer} AOSP`;
  }

  return {
    manufacturer,
    brand,
    romLabel,
    family,
    // MIUI/HyperOS drive dark mode from the vendor skin service and only react
    // to their own `settings` keys, so try those before the generic AOSP knob.
    prefersVendorDarkKeys: family === 'miui' || family === 'hyperos',
  };
}
