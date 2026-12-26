import { advise, type AdviseOptions } from './advise.ts'
import { inspect } from './inspect.ts'
import type { Answers, Report } from './types.ts'

export { advise, type AdviseOptions } from './advise.ts'
export { clean, type CleanResult } from './clean.ts'
export { loadEngine } from './credential.ts'
export { CREDENTIAL, DECLARE, htmlReport, LABEL } from './html.ts'
export { inspect } from './inspect.ts'
export { RULES, RULE_LIFETIME_DAYS, type NetworkRule } from './rules.ts'
export { TRUST_LIST_DATE } from './trust.ts'
export * from './types.ts'

/** Reads a file and says, for each network, what to expect and what to declare. */
export async function check(
  bytes: Uint8Array,
  answers: Answers = {},
  options: AdviseOptions = {},
): Promise<Report> {
  return advise(await inspect(bytes), answers, options)
}
