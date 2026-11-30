export type XenithFeeEstimateInput = {
  method: 'va' | 'cstore' | 'qris' | 'cc' | 'paylater' | 'ewallet';
  channel?: string;
  fee?: number;
  feeType?: 'FLAT' | 'PERCENT';
  additionalFee?: number;
};

/** Published customer-side fee estimates for Xenithpay IDR channels when fee metadata is present. */
export function estimateXenithFee(option: XenithFeeEstimateInput | undefined, amount: number): number {
  if (!option || !Number.isFinite(amount) || amount <= 0) return 0;
  const baseFee = Number(option.fee) || 0;
  const additional = Number(option.additionalFee) || 0;
  if (option.feeType === 'PERCENT') {
    return Math.round((amount * baseFee) / 100) + Math.round(additional);
  }
  return Math.round(baseFee + additional);
}
