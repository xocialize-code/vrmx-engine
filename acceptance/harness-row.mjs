// One WKWebView load, from the row the harness app writes (spike-cinematics/mac/Sources/main.swift). A pure function, no
// GPU: acceptance/test/harness-row.test.mjs holds it.

/**
 * The harness's own errors come first, so the matrix's log line and the few errors it keeps per load show them:
 *   - navError: the page failed to load, or its web content process ended (the harness then says timedOut, however soon);
 *   - jsError: reading the result threw, so the row has no result and none of the page's own errors.
 * Without them a lost result looks like a page that measured nothing. A navError beside a whole result lost nothing (the
 * page was ready all the same), so it is a warning and changes no verdict.
 * @param {Record<string, any> | undefined} row
 */
export function loadFromRow(row) {
  if (!row) return { result: null, errors: ['runner: the harness wrote no result'], warnings: [], timedOut: false, ua: null };
  const result = row.result ?? null, timedOut = !!row.timedOut, errors = [], warnings = [];
  if (row.navError) (timedOut || result === null ? errors : warnings).push(`runner: the page failed: ${row.navError}`);
  if (row.jsError) errors.push(`runner: the result couldn't be read: ${row.jsError}`);
  return { result, errors: [...errors, ...(row.errors ?? [])], warnings: [...warnings, ...(row.warnings ?? [])], timedOut, ua: row.ua, timerRes: row.timerRes };
}
