/**
 * Receipt text in one language. The English and Urdu text lives in the
 * screen text files (packages/ui/src/i18n, under "receipt"), so translators
 * work in one place and the build checks that no Urdu entry is missing.
 */
export interface ReceiptLabels {
  customerTitle: string;
  tailorTitle: string;
  copy: string;
  receiptNo: string;
  revision: string;
  booked: string;
  trial: string;
  delivery: string;
  customer: string;
  phone: string;
  garment: string;
  quantity: string;
  rate: string;
  amount: string;
  charges: string;
  discount: string;
  total: string;
  paid: string;
  outstanding: string;
  refundDue: string;
  instructions: string;
  pieces: string;
  bankDetails: string;
  scanNote: string;
  yes: string;
  no: string;
  pieceOf: string;
  /** Heading for an alteration request on the tailor slip. */
  alteration: string;
  /** Note under it: values marked * have changed. */
  changed: string;
}
