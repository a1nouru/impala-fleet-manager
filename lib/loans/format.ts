import { format } from "date-fns"

export const formatCurrency = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "AOA" })

export const todayISO = () => format(new Date(), "yyyy-MM-dd")
