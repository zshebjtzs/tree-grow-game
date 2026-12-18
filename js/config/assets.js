// Centralized URLs for reusable visual assets.
// Keep paths stable when replacing asset files; update consumers only when
// the asset location, format, or semantic role intentionally changes.
export const ASSETS = Object.freeze({
    brand: Object.freeze({
        logo: new URL('../../assets/brand/logo.svg', import.meta.url).href,
    }),
});
