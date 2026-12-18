import { describe, it, expect } from "vitest"
import { loanTotals, runningBalance, totalPaid } from "./balance"

const p = (amount: string, payment_date: string, created_at = "2026-01-01T00:00:00Z") => ({
  amount,
  payment_date,
  created_at,
})

describe("loan running balance", () => {
  it("orders payments by date and subtracts cumulatively", () => {
    const rows = runningBalance(410_400_000, [p("20000000", "2027-01-18"), p("30000000.00", "2026-12-18")])
    expect(rows.map((r) => r.payment.payment_date)).toEqual(["2026-12-18", "2027-01-18"])
    expect(rows.map((r) => r.balanceAfter)).toEqual([380_400_000, 360_400_000])
  })

  it("breaks same-day ties by entry time", () => {
    const rows = runningBalance(100, [p("10", "2026-12-18", "2026-12-18T10:00:00Z"), p("5", "2026-12-18", "2026-12-18T09:00:00Z")])
    expect(rows.map((r) => r.balanceAfter)).toEqual([95, 85])
  })

  it("sums numeric strings from Postgres", () => {
    expect(totalPaid([p("30000000.00", "2026-12-18"), p("0.50", "2026-12-19")])).toBe(30_000_000.5)
  })
})

describe("loan register totals", () => {
  it("counts instalments on open loans and the repaid amount on closed ones", () => {
    const totals = loanTotals([
      { amount: "410400000", status: "open", repaid_amount: null, loan_payments: [p("30000000", "2026-12-18")] },
      { amount: "2000000", status: "open", repaid_amount: null, loan_payments: [] },
      { amount: "1000", status: "closed", repaid_amount: "900", loan_payments: [] },
      { amount: "500", status: "closed", repaid_amount: null, loan_payments: [] },
    ])
    expect(totals).toEqual({ issued: 412_401_500, outstanding: 382_400_000, repaid: 30_001_400, openCount: 2 })
  })
})
