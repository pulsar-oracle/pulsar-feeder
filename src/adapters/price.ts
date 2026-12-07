/** Prices are submitted as integers scaled by 10^6. */
export const PRICE_SCALE = 1_000_000;

/**
 * Convert a price from a source API to the scaled integer the contract
 * stores. Throws for anything that isn't a finite, positive number, so a
 * source returning 0, a negative, NaN or a string is treated as failed and
 * left out of the median instead of being submitted (the contract rejects
 * non-positive values, which would otherwise fail the whole feed).
 */
export function toScaledPrice(price: unknown, source: string): bigint {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    throw new Error(`Invalid price from ${source}: ${String(price)}`);
  }
  const scaled = Math.round(price * PRICE_SCALE);
  if (scaled < 1) throw new Error(`Price from ${source} is too small to represent: ${price}`);
  return BigInt(scaled);
}
