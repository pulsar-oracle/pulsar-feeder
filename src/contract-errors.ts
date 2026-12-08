/**
 * Error codes of the Pulsar contract (see `errors.rs` in pulsar-contracts).
 * The codes are stable; unknown ones fall through unchanged.
 */
const CONTRACT_ERRORS: Record<number, string> = {
  1: "value must be positive",
  2: "feed is not registered on the contract (ask the admin to run register_feed)",
  3: "this feeder is not authorized (ask the admin to run add_feeder)",
  4: "min_submissions must be at least 1",
  5: "max_age is out of range",
};

/**
 * Turn a simulation error such as `HostError: Error(Contract, #3)` into
 * something an operator can act on. Returns the input when it isn't a
 * Pulsar contract error.
 */
export function describeContractError(message: string): string {
  const match = /Error\(Contract, #(\d+)\)/.exec(message);
  if (!match) return message;
  const meaning = CONTRACT_ERRORS[Number(match[1])];
  return meaning ? `${meaning} [${match[0]}]` : message;
}
