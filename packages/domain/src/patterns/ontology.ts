/**
 * Matches a stem that is a cardinal number, as the ontology writes numbers like "12" or "2.5".
 *
 * @example
 * Positive: "12", "2.5"
 * Negative: "twelve", "12th", ""
 */
export const IS_CARDINAL_NUMBER = /^[.\d]+$/
