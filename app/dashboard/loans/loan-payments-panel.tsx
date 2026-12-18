"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Loader2, Paperclip, PlusCircle, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/components/ui/use-toast";
import { useTranslation } from "@/hooks/useTranslation";
import { useAuth } from "@/context/AuthContext";
import { openStoredFile } from "@/lib/storage-url";
import { runningBalance, totalPaid } from "@/lib/loans/balance";
import { formatCurrency, todayISO } from "@/lib/loans/format";
import { loanService, Loan, LoanPayment } from "@/services/loanService";
import { LoanDocumentsField } from "./loan-documents-field";

const emptyForm = () => ({
  amount: "",
  payment_date: todayISO(),
  bank_reference: "",
  from_account: "",
  notes: "",
});

/** Instalments paid against one loan, with what is still owed after each. */
export function LoanPaymentsPanel(props: { loan: Loan; onChanged: () => Promise<void> }) {
  const { t } = useTranslation("financials");
  const { user } = useAuth();
  const { loan, onChanged } = props;

  const loanAmount = Number(loan.amount);
  // Balances accrue oldest-first; the list reads newest-first.
  const rows = runningBalance(loanAmount, loan.loan_payments).reverse();
  const paid = totalPaid(loan.loan_payments);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LoanPayment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openForm = () => {
    setForm(emptyForm());
    setFiles([]);
    setFormOpen(true);
  };

  const save = async () => {
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({
        title: t("loans.messages.amountRequired", "Enter a valid amount"),
        description: t("loans.payments.amountRequiredDesc", "The payment must be greater than zero."),
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      await loanService.addPayment(
        loan.id,
        {
          amount,
          payment_date: form.payment_date,
          bank_reference: form.bank_reference.trim() || null,
          from_account: form.from_account.trim() || null,
          notes: form.notes.trim() || null,
        },
        user?.email || "",
        files
      );
      toast({
        title: t("loans.payments.saved", "Payment recorded"),
        description: t("loans.payments.savedDesc", "The balance was updated."),
      });
      setFormOpen(false);
      await onChanged();
    } catch (error) {
      console.error("Error saving loan payment:", error);
      toast({
        title: t("messages.error", "Error"),
        description: t("loans.payments.saveFailed", "Could not save the payment."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await loanService.deletePayment(deleteTarget);
      setDeleteTarget(null);
      await onChanged();
    } catch (error) {
      console.error("Error deleting loan payment:", error);
      toast({
        title: t("messages.error", "Error"),
        description: t("loans.payments.deleteFailed", "Could not delete the payment."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-4 text-left font-normal" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            <span className="text-muted-foreground">{t("loans.payments.loan", "Loan")}: </span>
            <span className="font-medium">{formatCurrency(loanAmount)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">{t("loans.payments.paid", "Paid")}: </span>
            <span className="font-medium text-emerald-600">{formatCurrency(paid)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">{t("loans.payments.balance", "Balance")}: </span>
            <span className="font-medium text-amber-600">{formatCurrency(loanAmount - paid)}</span>
          </span>
        </div>
        <Button size="sm" variant="outline" onClick={openForm}>
          <PlusCircle className="mr-2 h-4 w-4" />
          {t("loans.payments.add", "Record payment")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          {t("loans.payments.empty", "No payments recorded against this loan yet.")}
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="max-sm:hidden">
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">{t("loans.payments.date", "Date")}</th>
              <th className="py-2 pr-3 text-right font-medium">{t("loans.payments.amount", "Amount")}</th>
              <th className="py-2 pr-3 font-medium">{t("loans.payments.bankInfo", "Bank details")}</th>
              <th className="py-2 pr-3 font-medium">{t("loans.payments.slips", "Bank slip")}</th>
              <th className="py-2 pr-3 text-right font-medium">{t("loans.payments.balanceAfter", "Balance after")}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ payment, balanceAfter }) => (
              <tr key={payment.id} className="border-b last:border-0 align-top">
                <td className="py-2 pr-3 whitespace-nowrap">
                  {format(parseISO(payment.payment_date), "dd MMM yyyy")}
                </td>
                <td className="py-2 pr-3 text-right font-medium whitespace-nowrap">
                  {formatCurrency(Number(payment.amount))}
                </td>
                <td className="py-2 pr-3 text-xs">
                  {payment.bank_reference && (
                    <div>
                      {t("loans.payments.reference", "Ref")}: {payment.bank_reference}
                    </div>
                  )}
                  {payment.from_account && (
                    <div className="text-muted-foreground">
                      {t("loans.payments.from", "From")}: {payment.from_account}
                    </div>
                  )}
                  {payment.notes && <div className="text-muted-foreground">{payment.notes}</div>}
                </td>
                <td className="py-2 pr-3">
                  {payment.documents.length === 0 ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    payment.documents.map((doc) => (
                      <button
                        key={doc.url}
                        type="button"
                        onClick={() => openStoredFile(doc.url)}
                        className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
                      >
                        <Paperclip className="h-3 w-3 shrink-0" />
                        {doc.name}
                      </button>
                    ))
                  )}
                </td>
                <td className="py-2 pr-3 text-right font-medium whitespace-nowrap text-amber-600">
                  {formatCurrency(balanceAfter)}
                </td>
                <td className="py-2 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeleteTarget(payment)}
                    title={t("loans.actions.delete", "Delete")}
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("loans.payments.add", "Record payment")}</DialogTitle>
            <DialogDescription>
              {loan.borrower_name} · {t("loans.payments.balance", "Balance")}{" "}
              {formatCurrency(loanAmount - paid)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="payment-amount">{t("loans.payments.amountKz", "Amount (Kz)")} *</Label>
                <Input
                  id="payment-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment-date">{t("loans.payments.date", "Date")} *</Label>
                <Input
                  id="payment-date"
                  type="date"
                  value={form.payment_date}
                  onChange={(e) => setForm({ ...form, payment_date: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="payment-reference">
                  {t("loans.payments.referenceLabel", "Bank reference / transfer ID")}
                </Label>
                <Input
                  id="payment-reference"
                  value={form.bank_reference}
                  onChange={(e) => setForm({ ...form, bank_reference: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment-from">{t("loans.payments.fromLabel", "Paid from (bank / account)")}</Label>
                <Input
                  id="payment-from"
                  value={form.from_account}
                  onChange={(e) => setForm({ ...form, from_account: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment-notes">{t("loans.form.notes", "Notes")}</Label>
              <Textarea
                id="payment-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
            <LoanDocumentsField documents={[]} onDocumentsChange={() => {}} files={files} onFilesChange={setFiles} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              {t("buttons.cancel", "Cancel")}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("buttons.save", "Save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("loans.payments.deleteTitle", "Delete this payment?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("loans.payments.deleteDesc", "The payment and its bank slip are removed and the balance goes back up.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("buttons.cancel", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("loans.actions.delete", "Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
