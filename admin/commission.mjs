// Pure calculation for use inside a trusted server-side payment verification transaction.
export function calculateCommission(paymentPaise, settings) {
  if (!Number.isSafeInteger(paymentPaise) || paymentPaise <= 0) throw Error('Invalid payment');
  const {mode, value} = settings;
  if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid commission');
  if (mode === 'fixed') return value;
  if (mode === 'percentage' && value <= 10000) return Number((BigInt(paymentPaise)*BigInt(value)+5000n)/10000n);
  throw Error('Invalid commission mode');
}
export function payoutStatus(earned, paid) {
  if (![earned,paid].every(Number.isSafeInteger) || earned < 0 || paid < 0 || paid > earned) throw Error('Invalid balance');
  return {due:earned-paid,status:paid===earned?'Paid':paid===0?'Unpaid':'Partially Paid'};
}
