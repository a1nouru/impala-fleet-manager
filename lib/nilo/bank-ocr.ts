// What Claude reads off a bank statement. The schema is the wire contract for the "bank_ocr"
// action: the server hands it to the model, the upload dialog imports its type.
// zod/v4: the Anthropic SDK's output-format helper only serializes v4 schemas.
import { z } from "zod/v4";

export const bankOcrSchema = z.object({
  bank: z.string().nullable().describe("The bank's name"),
  account_no: z.string().nullable().describe("Account number or IBAN exactly as printed"),
  period_start: z.string().nullable().describe("First day the statement covers, yyyy-MM-dd"),
  period_end: z.string().nullable().describe("Last day the statement covers, yyyy-MM-dd"),
  opening_balance: z.number().nullable().describe("Balance before the first transaction, in Kz"),
  closing_balance: z.number().nullable().describe("Balance after the last transaction, in Kz"),
  lines: z.array(
    z.object({
      date: z.string().describe("Transaction (movement) date as yyyy-MM-dd"),
      description: z.string().describe("The transaction's text exactly as printed"),
      amount: z.number().describe("The transaction amount in Kz, always positive"),
      direction: z.enum(["debit", "credit"]).describe("debit = money leaving the account, credit = money entering"),
      balance: z.number().nullable().describe("Running balance printed after this transaction, if any"),
    }),
  ),
});

export const BANK_OCR_SYSTEM = `You transcribe Angolan bank account statements (extractos bancários) into structured data for an audit.

Rules:
- The pages belong to one statement, in order. Read every page.
- One output line per transaction, in the order printed. Do not merge, skip or summarise transactions, and do not output carried-forward or subtotal rows as transactions.
- Angolan numbers use '.' for thousands and ',' for decimals: "85.000,00" is 85000.
- amount is always positive. direction says which way the money went: a value in the débito column, or one that lowers the running balance, is "debit"; a value in the crédito column, or one that raises it, is "credit".
- Use the movement date (data do movimento), not the value date, when both are printed.
- opening_balance is the balance before the first transaction (saldo anterior / saldo inicial); closing_balance is the balance after the last one (saldo final).
- Use null for anything not legible or not printed. Never invent values.`;

export type BankOcr = z.infer<typeof bankOcrSchema>;
