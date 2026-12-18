// Centralized URLs for reusable visual assets.
// Keep these paths stable when replacing asset files; update consumers only
// when the asset location or format intentionally changes.
export const ASSETS = Object.freeze({
    brand: Object.freeze({
        logo: new URL('../../assets/brand/logo.svg', import.meta.url).href,
    }),
});
