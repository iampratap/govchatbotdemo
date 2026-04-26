/**
 * Public base URL for absolute links in JSON and HTML (e.g. PDF download).
 * Set APP_ORIGIN in production (e.g. https://example.com). Defaults to http://localhost:PORT.
 */
export function getPublicAppOrigin(): string {
  return (process.env.APP_ORIGIN ?? `http://localhost:${process.env.PORT ?? "3000"}`).replace(
    /\/$/,
    ""
  );
}
