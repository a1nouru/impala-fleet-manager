export interface PaymentLike {
  amount: number | string
  payment_date: string
  created_at: string
}

export interface PaymentWithBalance<P> {
  payment: P
  balanceAfter: number
}

/** Oldest first, each payment paired with what was still owed right after it. */
export function runningBalance<P extends PaymentLike>(
  loanAmount: number,
  payments: P[]
): PaymentWithBalance<P>[] {
  const ordered = [...payments].sort(
    (a, b) =>
      a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at)
  )
  let balance = loanAmount
  return ordered.map((payment) => {
    balance -= Number(payment.amount)
    return { payment, balanceAfter: balance }
  })
}

export function totalPaid(payments: PaymentLike[]): number {
  return payments.reduce((sum, p) => sum + Number(p.amount), 0)
}

interface LoanLike {
  amount: number | string
  status: "open" | "closed"
  repaid_amount: number | string | null
  loan_payments: PaymentLike[]
}

/** Register totals: an open loan counts its instalments as repaid; a closed one its final repaid amount. */
export function loanTotals(loans: LoanLike[]) {
  let issued = 0
  let outstanding = 0
  let repaid = 0
  let openCount = 0
  for (const loan of loans) {
    const amount = Number(loan.amount)
    issued += amount
    if (loan.status === "open") {
      const paid = totalPaid(loan.loan_payments)
      outstanding += amount - paid
      repaid += paid
      openCount += 1
    } else {
      repaid += Number(loan.repaid_amount ?? amount)
    }
  }
  return { issued, outstanding, repaid, openCount }
}
