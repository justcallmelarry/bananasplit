// The one prerendered page: static HTML for a fast first paint and for crawlers. The rest of the
// app is a client-rendered SPA (`ssr = false` in the root layout).
export const prerender = true;
export const ssr = true;
