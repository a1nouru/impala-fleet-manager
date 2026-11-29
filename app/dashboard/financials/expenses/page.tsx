"use client";

import { MobileFold } from "@/components/mobile/fold"
import { useState, useEffect } from "react";
import { openStoredFile } from "@/lib/storage-url";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Filter, CalendarIcon, Receipt, Eye, Edit, Trash2, Download, ChevronLeft, ChevronRight, Upload, X, FileText, Plus } from "lucide-react";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { financialService, DailyReport, DailyExpense } from "@/services/financialService";
import { vehicleService } from "@/services/vehicleService";
import { hrService, type Employee } from "@/services/hrService";
import { DriverPicker } from "@/components/driver-picker";
import { toast } from "@/components/ui/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { format, parseISO, isWithinInterval, startOfDay, endOfDay, subDays } from "date-fns";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AGASEKE_PLATES, isAgasekeVehicle } from "@/lib/constants";
import { useTranslation } from "@/hooks/useTranslation";
import { useAuth } from "@/context/AuthContext";
import { FUEL_PRICE_PER_LITER } from "@/lib/fuel/consumption";

// Extended expense interface with report data
interface ExpenseWithReport extends DailyExpense {
  report: {
    id: string;
    report_date: string;
    vehicle_plate: string;
    route?: string;
  };
}


// Helper to format currency
const formatCurrency = (value: number) => {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "AOA",
  });
};

// Group expenses by date
const groupExpensesByDate = (expenses: ExpenseWithReport[]) => {
  const grouped = expenses.reduce((acc, expense) => {
    const date = format(parseISO(expense.report.report_date), "yyyy-MM-dd");
    if (!acc[date]) {
      acc[date] = [];
    }
    acc[date].push(expense);
    return acc;
  }, {} as Record<string, ExpenseWithReport[]>);

  return Object.entries(grouped).map(([date, expenses]) => ({
    date,
    expenses,
    totalAmount: expenses.reduce((sum, expense) => sum + expense.amount, 0),
    expenseCount: expenses.length,
    vehicles: [...new Set(expenses.map(e => e.report.vehicle_plate))],
  })).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
};

// Utility function to export expenses to Excel
const exportExpensesToExcel = (data: ExpenseWithReport[], filename: string) => {
  const headers = [
    "Date",
    "Vehicle Plate",
    "Route",
    "Category",
    "Description",
    "Amount (AOA)"
  ];

  const excelData = [
    headers.join('\t'),
    ...data.map(expense => [
      expense.report.report_date,
      expense.report.vehicle_plate,
      expense.report.route || '',
      expense.category || '',
      expense.description || '',
      expense.amount || 0,
    ].join('\t'))
  ].join('\n');

  const blob = new Blob([excelData], { 
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=utf-8;' 
  });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Expenses are logged the day after the operation they belong to, so the date defaults to yesterday.
const emptyNewExpense = () => ({
  category: "",
  vehicle_id: "",
  expense_date: format(subDays(new Date(), 1), "yyyy-MM-dd"),
  route: "",
  description: "",
  amount: "",
  liters: "",
  driver_id: "",
});

export default function AllExpensesPage() {
  const { t } = useTranslation('financials');
  const { user } = useAuth();
  const pathname = usePathname();
  const [expenses, setExpenses] = useState<ExpenseWithReport[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filter states
  const [dateFilter, setDateFilter] = useState<{
    from: Date | undefined;
    to: Date | undefined;
  }>({
    from: new Date(),
    to: new Date(),
  });
  const [groupByDate, setGroupByDate] = useState(true);
  const [expenseTypeFilter, setExpenseTypeFilter] = useState<string>("all");
  const [reportTypeFilter, setReportTypeFilter] = useState<"all" | "agaseke" | "regular">("all");

  // Dialog states for expense operations
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<ExpenseWithReport | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Edit expense states
  const [editedExpenseData, setEditedExpenseData] = useState<{
    category: string;
    description: string;
    amount: number;
    receipt_url?: string;
  }>({
    category: "",
    description: "",
    amount: 0,
  });
  const [selectedExpenseType, setSelectedExpenseType] = useState<string>("");
  const [customExpenseType, setCustomExpenseType] = useState<string>("");
  const [editedLiters, setEditedLiters] = useState<string>("");

  // Derive a liters figure from a stored fuel amount for editing.
  const litersFromAmount = (amount: number) =>
    amount > 0 ? String(Math.round((amount / FUEL_PRICE_PER_LITER) * 100) / 100) : "";

  // State for fuel receipt uploads
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [currentReceiptUrl, setCurrentReceiptUrl] = useState<string>("");
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const recordsPerPage = 20;

  // Download state
  const [downloadDialogOpen, setDownloadDialogOpen] = useState(false);
  const [downloadDateRange, setDownloadDateRange] = useState<{
    from: Date | undefined;
    to: Date | undefined;
  }>({
    from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // 30 days ago
    to: new Date(),
  });

  // Standalone "Add Expense" flow (report-free vehicle expenses)
  const [vehicles, setVehicles] = useState<{ id: string; plate: string }[]>([]);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newExpense, setNewExpense] = useState(emptyNewExpense);
  const [newReceiptFile, setNewReceiptFile] = useState<File | null>(null);

  const resetNewExpense = () => {
    setNewExpense(emptyNewExpense());
    setNewReceiptFile(null);
  };

  const fetchVehicles = async () => {
    try {
      const data = await vehicleService.getVehicles();
      setVehicles(
        (data || [])
          .filter((v: any) => v?.id && v?.plate)
          .map((v: any) => ({ id: v.id, plate: v.plate }))
      );
    } catch (error) {
      console.error("Failed to load vehicles", error);
    }
  };

  const handleCreateStandaloneExpense = async () => {
    const isFuel = newExpense.category === "Fuel";
    // For fuel the amount is always derived from liters, so the two can never disagree.
    const litersNum = parseFloat(newExpense.liters);
    const amountNum = isFuel
      ? Math.round(litersNum * FUEL_PRICE_PER_LITER * 100) / 100
      : parseFloat(newExpense.amount);
    if (!newExpense.category || !newExpense.vehicle_id || !newExpense.expense_date || isNaN(amountNum) || amountNum <= 0) {
      toast({
        title: "Validation Error",
        description: isFuel
          ? "Please choose a vehicle, a date, and a valid number of liters."
          : "Please choose a category, a vehicle, a date, and a valid amount.",
        variant: "destructive",
      });
      return;
    }

    const driver = employees.find((e) => e.id === newExpense.driver_id);
    if (isFuel && !driver) {
      toast({
        title: "❌ Driver required",
        description: "Please select the driver for this fuel expense.",
        variant: "destructive",
      });
      return;
    }

    // Fuel expenses require a receipt, matching the in-report rule.
    if (newExpense.category === "Fuel" && !newReceiptFile) {
      toast({
        title: "❌ Receipt required",
        description: "A fuel receipt is required for fuel expenses.",
        variant: "destructive",
      });
      return;
    }

    setIsCreating(true);
    try {
      let receiptUrl = "";
      if (newExpense.category === "Fuel" && newReceiptFile && user?.id) {
        setIsUploadingReceipt(true);
        try {
          receiptUrl = await financialService.uploadFuelReceipt(newReceiptFile, user.id);
        } finally {
          setIsUploadingReceipt(false);
        }
      }

      await financialService.createDailyExpense({
        report_id: null,
        vehicle_id: newExpense.vehicle_id,
        expense_date: newExpense.expense_date,
        route: isFuel ? null : newExpense.route.trim() || null,
        category: newExpense.category,
        description: newExpense.description.trim() || undefined,
        amount: amountNum,
        receipt_url: receiptUrl || undefined,
        driver_name: isFuel && driver ? driver.nome : null,
      } as Omit<DailyExpense, "id" | "created_at" | "updated_at">);

      toast({ title: "✅ Success", description: "Expense added successfully." });
      setIsAddDialogOpen(false);
      resetNewExpense();
      fetchExpenses();
    } catch (error) {
      toast({ title: "❌ Error", description: "Failed to add expense.", variant: "destructive" });
    } finally {
      setIsCreating(false);
    }
  };

  const fetchExpenses = async () => {
    try {
      setIsLoading(true);
      const reportsData = await financialService.getDailyReports();
      
      // Extract all expenses with their report information
      const allExpenses: ExpenseWithReport[] = [];
      reportsData.forEach(report => {
        if (report.daily_expenses && report.daily_expenses.length > 0) {
          report.daily_expenses.forEach(expense => {
            allExpenses.push({
              ...expense,
              report: {
                id: report.id,
                report_date: report.report_date,
                vehicle_plate: report.vehicles?.plate || 'Unknown',
                route: report.route,
              }
            });
          });
        }
      });

      // Merge in standalone (report-free) expenses, shaping them like report-backed
      // ones so the rest of the page (filtering, grouping, edit, delete) is unchanged.
      const standalone = await financialService.getStandaloneExpenses();
      standalone.forEach(expense => {
        if (!expense.expense_date) return;
        allExpenses.push({
          ...expense,
          report: {
            id: '',
            report_date: expense.expense_date,
            vehicle_plate: expense.vehicles?.plate || 'Unknown',
            route: expense.route || undefined,
          }
        });
      });

      setExpenses(allExpenses);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to load expenses.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchExpenses();
    fetchVehicles();
    hrService.getActiveEmployees().then(setEmployees);
  }, []);

  // Filter expenses based on selected filters
  const filteredExpenses = expenses.filter(expense => {
    const expenseDate = parseISO(expense.report.report_date);
    
    // Date filter
    let dateMatch = true;
    if (dateFilter.from || dateFilter.to) {
      if (dateFilter.from && dateFilter.to) {
        dateMatch = isWithinInterval(expenseDate, {
          start: startOfDay(dateFilter.from),
          end: endOfDay(dateFilter.to),
        });
      } else if (dateFilter.from) {
        dateMatch = expenseDate >= startOfDay(dateFilter.from);
      } else if (dateFilter.to) {
        dateMatch = expenseDate <= endOfDay(dateFilter.to);
      }
    }
    
    // Expense type filter
    const typeMatch = expenseTypeFilter === "all" || (expense.category && expense.category.toLowerCase() === expenseTypeFilter.toLowerCase());
    
    // Report type filter (agaseke vs regular)
    let reportTypeMatch = true;
    if (reportTypeFilter === "agaseke") {
      reportTypeMatch = isAgasekeVehicle(expense.report.vehicle_plate);
    } else if (reportTypeFilter === "regular") {
      reportTypeMatch = !isAgasekeVehicle(expense.report.vehicle_plate);
    }
    
    return dateMatch && typeMatch && reportTypeMatch;
  });

  // Pagination logic for individual expenses view
  const totalRecords = filteredExpenses.length;
  const totalPages = Math.ceil(totalRecords / recordsPerPage);
  const startIndex = (currentPage - 1) * recordsPerPage;
  const endIndex = startIndex + recordsPerPage;
  const currentPageExpenses = filteredExpenses.slice(startIndex, endIndex);

  // Group or show individual expenses
  const displayData = groupByDate ? groupExpensesByDate(filteredExpenses) : null;

  const handleViewDetails = (dateString: string) => {
    const date = parseISO(dateString);
    setDateFilter({ from: date, to: date });
    setGroupByDate(false);
  };

  // Expense operation handlers
  const handleViewExpense = (expense: ExpenseWithReport) => {
    setSelectedExpense(expense);
    setIsViewDialogOpen(true);
  };

  const handleEditExpense = (expense: ExpenseWithReport) => {
    setSelectedExpense(expense);
    setEditedExpenseData({
      category: expense.category || "",
      description: expense.description || "",
      amount: expense.amount || 0,
      receipt_url: expense.receipt_url,
    });

    // Set the expense type for editing
    if (["Fuel", "Subsidy"].includes(expense.category || "")) {
      setSelectedExpenseType(expense.category);
      setCustomExpenseType("");
      if (expense.category === "Fuel") {
        setCurrentReceiptUrl(expense.receipt_url || "");
        setEditedLiters(litersFromAmount(expense.amount || 0));
      }
    } else {
      setSelectedExpenseType("Other");
      setCustomExpenseType(expense.category || "");
    }
    
    // Reset file state
    setReceiptFile(null);
    setIsEditDialogOpen(true);
  };

  const handleDeleteExpense = (expense: ExpenseWithReport) => {
    setSelectedExpense(expense);
    setIsDeleteDialogOpen(true);
  };

  const handleExpenseInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setEditedExpenseData(prev => ({ 
      ...prev, 
      [name]: name === "amount" ? parseFloat(value) || 0 : value 
    }));
  };

  const handleExpenseTypeChange = (value: string) => {
    setSelectedExpenseType(value);
    if (value !== "Other") {
      setEditedExpenseData(prev => ({ ...prev, category: value }));
      setCustomExpenseType("");
    } else {
      setEditedExpenseData(prev => ({ ...prev, category: customExpenseType }));
    }
    if (value === "Fuel") {
      setEditedLiters(litersFromAmount(editedExpenseData.amount || 0));
    }
  };

  const handleEditedLitersChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setEditedLiters(value);
    const litersNum = parseFloat(value);
    setEditedExpenseData(prev => ({
      ...prev,
      amount: isNaN(litersNum) ? 0 : Math.round(litersNum * FUEL_PRICE_PER_LITER * 100) / 100,
    }));
  };

  const handleCustomExpenseTypeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setCustomExpenseType(value);
    setEditedExpenseData(prev => ({ ...prev, category: value }));
  };

  // Receipt upload handlers
  const handleReceiptFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf'];
      const maxSize = 5 * 1024 * 1024; // 5MB
      
      if (!allowedTypes.includes(file.type)) {
        toast({
          title: "❌ Invalid File Type",
          description: "Please upload PDF, JPG, or PNG files only.",
          variant: "destructive",
        });
        return;
      }
      
      if (file.size > maxSize) {
        toast({
          title: "❌ File Too Large",
          description: "Maximum file size is 5MB.",
          variant: "destructive",
        });
        return;
      }
      
      setReceiptFile(file);
    }
  };

  const removeReceiptFile = () => {
    setReceiptFile(null);
  };

  const removeCurrentReceipt = () => {
    setCurrentReceiptUrl("");
    setEditedExpenseData(prev => ({ ...prev, receipt_url: "" }));
  };

  const handleUpdateExpense = async () => {
    if (!selectedExpense || !editedExpenseData.category || !editedExpenseData.amount) {
      toast({
        title: "Validation Error",
        description: "Please provide a valid category and amount.",
        variant: "destructive",
      });
      return;
    }

    setIsUpdating(true);
    try {
      let finalExpenseData = { ...editedExpenseData };
      
      // Handle receipt upload/update for fuel expenses
      if (selectedExpenseType === "Fuel") {
        if (receiptFile && user?.id) {
          setIsUploadingReceipt(true);
          try {
            // Delete old receipt if exists
            if (selectedExpense.receipt_url) {
              await financialService.deleteFuelReceipt(selectedExpense.receipt_url);
            }
            // Upload new receipt
            const receiptUrl = await financialService.uploadFuelReceipt(receiptFile, user.id);
            finalExpenseData.receipt_url = receiptUrl;
          } catch (uploadError) {
            console.error("Receipt upload failed:", uploadError);
            toast({
              title: "⚠️ Receipt Upload Failed",
              description: "Expense will be updated without new receipt.",
              variant: "destructive",
            });
          } finally {
            setIsUploadingReceipt(false);
          }
        } else if (currentReceiptUrl === "" && selectedExpense.receipt_url) {
          // Receipt was removed
          try {
            await financialService.deleteFuelReceipt(selectedExpense.receipt_url);
            finalExpenseData.receipt_url = "";
          } catch (deleteError) {
            console.error("Receipt deletion failed:", deleteError);
          }
        }
      }

      await financialService.updateDailyExpense(selectedExpense.id, finalExpenseData);
      toast({
        title: "✅ Success",
        description: "Expense updated successfully.",
      });
      setIsEditDialogOpen(false);
      
      // Reset receipt state
      setReceiptFile(null);
      setCurrentReceiptUrl("");
      
      fetchExpenses(); // Refresh expenses list
    } catch (error) {
      toast({
        title: "❌ Error",
        description: "Failed to update expense.",
        variant: "destructive",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedExpense) return;

    setIsUpdating(true);
    try {
      await financialService.deleteDailyExpense(selectedExpense.id);
      toast({
        title: "✅ Success",
        description: "Expense deleted successfully.",
      });
      setIsDeleteDialogOpen(false);
      fetchExpenses(); // Refresh expenses list
    } catch (error) {
      toast({
        title: "❌ Error",
        description: "Failed to delete expense.",
        variant: "destructive",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const expenseSubNavItems = [
    {
      name: t("allExpenses.title"),
      href: "/dashboard/financials/expenses",
    },
    {
      name: t("navigation.companyExpenses"),
      href: "/dashboard/financials/company-expenses",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="max-sm:sr-only text-2xl font-semibold flex items-center gap-2">
            <Receipt className="h-6 w-6" />
            {t("allExpenses.title")}
          </h2>
          <p className="max-sm:hidden text-muted-foreground">{t("allExpenses.subtitle")}</p>
        </div>
        <Button
          onClick={() => { resetNewExpense(); setIsAddDialogOpen(true); }}
          className="gap-2"
        >
          <Plus className="h-4 w-4" />
          Add Expense
        </Button>
      </div>

      {/* Sub Navigation */}
      <div className="flex border-b">
        {expenseSubNavItems.map((item) => (
          <Link
            key={item.name}
            href={item.href}
            className={cn(
              "px-4 py-2 text-sm font-medium",
              pathname === item.href
                ? "bg-black text-white border-b-2 border-black"
                : "text-muted-foreground hover:text-black"
            )}
          >
            {item.name}
          </Link>
        ))}
      </div>

      {/* Filters */}
      <MobileFold>
      <Card>
          <CardHeader className="max-sm:hidden">
            <CardTitle className="flex items-center gap-2">
              <Filter className="h-4 w-4" />
              {t("filters.filters")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Date Range */}
              <div className="space-y-2">
                <Label>{t("filters.from")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full justify-start text-left font-normal",
                        !dateFilter.from && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dateFilter.from ? format(dateFilter.from, "PPP") : t("filters.pickDate")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={dateFilter.from}
                      onSelect={(date) => setDateFilter(prev => ({ ...prev, from: date }))}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>
  
              <div className="space-y-2">
                <Label>{t("filters.to")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full justify-start text-left font-normal",
                        !dateFilter.to && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dateFilter.to ? format(dateFilter.to, "PPP") : t("filters.pickDate")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={dateFilter.to}
                      onSelect={(date) => setDateFilter(prev => ({ ...prev, to: date }))}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>
  
              {/* Expense Type Filter */}
              <div className="space-y-2">
                <Label>Expense Type</Label>
                <Select value={expenseTypeFilter} onValueChange={setExpenseTypeFilter}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    <SelectItem value="fuel">{t("expenses.categories.fuel")}</SelectItem>
                    <SelectItem value="subsidy">{t("expenses.categories.subsidy")}</SelectItem>
                    <SelectItem value="other">{t("expenses.categories.other")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
  
              {/* Report Type Filter */}
              <div className="space-y-2">
                <Label>{t("filters.reportType")}</Label>
                <Select value={reportTypeFilter} onValueChange={(value: "all" | "agaseke" | "regular") => setReportTypeFilter(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("filters.allVehicles")}</SelectItem>
                    <SelectItem value="agaseke">{t("filters.agasekeVehicles")}</SelectItem>
                    <SelectItem value="regular">{t("filters.regularVehicles")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
  
            <div className="flex flex-col sm:flex-row gap-4 mt-4">
              {/* View Toggle */}
              <div className="flex items-center gap-2">
                <Label>{t("filters.view")}</Label>
                <div className="flex rounded-md border">
                  <Button
                    variant={groupByDate ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setGroupByDate(true)}
                    className="rounded-r-none"
                  >
                    {t("allExpenses.groupedByDate")}
                  </Button>
                  <Button
                    variant={!groupByDate ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setGroupByDate(false)}
                    className="rounded-l-none"
                  >
                    {t("allExpenses.individualExpenses")}
                  </Button>
                </div>
              </div>
  
              {/* Clear Filters */}
              <Button
                variant="outline"
                onClick={() => {
                  setDateFilter({ from: new Date(), to: new Date() });
                  setExpenseTypeFilter("all");
                  setReportTypeFilter("all");
                  setGroupByDate(true);
                }}
              >
                {t("filters.clearFilters")}
              </Button>
  
              {/* Download Button */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDownloadDialogOpen(true)}
                className="h-9"
              >
                <Download className="h-4 w-4 mr-2" />
                               <span className="hidden sm:inline">Download</span>
                 <span className="sm:hidden">Excel</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      </MobileFold>

      {/* Expenses Table */}
      <Card>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center items-center h-64">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : groupByDate && displayData ? (
            // Grouped by Date View
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("table.date")}</TableHead>
                  <TableHead>{t("table.vehicles")}</TableHead>
                  <TableHead className="text-right">{t("allExpenses.totalAmount")}</TableHead>
                  <TableHead>{t("table.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayData.map((group) => (
                  <TableRow key={group.date}>
                    <TableCell>{format(parseISO(group.date), "MMMM do, yyyy")}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span>{group.vehicles.length} vehicles</span>
                          <div className="flex gap-1">
                            {group.vehicles.some(plate => isAgasekeVehicle(plate)) && (
                              <Badge variant="outline" className="text-xs bg-blue-50 text-blue-600 border-blue-200">
                                Agaseke
                              </Badge>
                            )}
                            {group.vehicles.some(plate => !isAgasekeVehicle(plate)) && (
                              <Badge variant="outline" className="text-xs bg-gray-50 text-gray-600 border-gray-200">
                                Regular
                              </Badge>
                            )}
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {group.vehicles.join(', ')}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{formatCurrency(group.totalAmount)}</TableCell>
                    <TableCell>
                      <Button variant="outline" size="sm" onClick={() => handleViewDetails(group.date)}>
                        {t("table.viewDetails")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-bold">{t("table.total")}</TableCell>
                  <TableCell className="text-right font-bold">{formatCurrency(displayData.reduce((acc, group) => acc + group.totalAmount, 0))}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          ) : (
            // Individual Expenses View
            <>
              {filteredExpenses.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("table.date")}</TableHead>
                      <TableHead>{t("table.vehicle")}</TableHead>
                      <TableHead className="hidden sm:table-cell">{t("table.route")}</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="hidden sm:table-cell">Description</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">{t("table.actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {currentPageExpenses.map((expense) => (
                      <TableRow key={expense.id}>
                        <TableCell>{format(parseISO(expense.report.report_date), "PP")}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span>{expense.report.vehicle_plate}</span>
                            {isAgasekeVehicle(expense.report.vehicle_plate) && (
                              <Badge variant="outline" className="text-xs bg-blue-50 text-blue-600 border-blue-200">
                                {t("status.agaseke")}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">{expense.report.route || "-"}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary">{expense.category}</Badge>
                            {/* Receipt indicator for fuel expenses */}
                            {expense.category.toLowerCase() === "fuel" && expense.receipt_url && (
                              <div 
                                className="flex items-center cursor-pointer text-blue-600 hover:text-blue-800"
                                onClick={() => openStoredFile(expense.receipt_url)}
                                title="Click to view fuel receipt"
                              >
                                <FileText className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">{expense.description || "-"}</TableCell>
                        <TableCell className="text-right font-medium">{formatCurrency(expense.amount)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleViewExpense(expense)}
                              className="h-8 w-8 p-0"
                              title="View expense details"
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEditExpense(expense)}
                              className="h-8 w-8 p-0"
                              title="Edit expense"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteExpense(expense)}
                              className="h-8 w-8 p-0 hover:bg-red-50"
                              title="Delete expense"
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={6} className="font-bold">{t("table.total")}</TableCell>
                      <TableCell className="text-right font-bold">
                        {formatCurrency(filteredExpenses.reduce((acc, expense) => acc + expense.amount, 0))}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <p className="text-sm">{t("allExpenses.noExpensesFound")}</p>
                </div>
              )}
              
              {/* Pagination Controls for Individual Expenses */}
              {!groupByDate && filteredExpenses.length > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-4 border-t space-y-2 sm:space-y-0">
                  <div className="text-sm text-muted-foreground text-center sm:text-left">
                    Showing <span className="font-medium">{currentPageExpenses.length}</span> of{" "}
                    <span className="font-medium">{totalRecords}</span> expenses
                  </div>
                  <div className="flex items-center space-x-2">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} 
                      disabled={currentPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} 
                      disabled={currentPage === totalPages}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* View Expense Dialog */}
      <Dialog open={isViewDialogOpen} onOpenChange={setIsViewDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("allExpenses.expenseDetails")}</DialogTitle>
          </DialogHeader>
          {selectedExpense && (
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-sm font-medium">Date</Label>
                  <p className="text-sm">{format(parseISO(selectedExpense.report.report_date), "PPP")}</p>
                </div>
                <div>
                  <Label className="text-sm font-medium">Vehicle</Label>
                  <p className="text-sm">{selectedExpense.report.vehicle_plate}</p>
                </div>
                <div>
                  <Label className="text-sm font-medium">Route</Label>
                  <p className="text-sm">{selectedExpense.report.route || "-"}</p>
                </div>
                <div>
                  <Label className="text-sm font-medium">Category</Label>
                  <p className="text-sm">{selectedExpense.category}</p>
                </div>
                <div>
                  <Label className="text-sm font-medium">Amount</Label>
                  <p className="text-sm font-semibold">{formatCurrency(selectedExpense.amount)}</p>
                </div>
                <div>
                  <Label className="text-sm font-medium">Description</Label>
                  <p className="text-sm">{selectedExpense.description || "-"}</p>
                </div>
                
                {/* Receipt section for fuel expenses */}
                {selectedExpense.category.toLowerCase() === "fuel" && (
                  <div>
                    <Label className="text-sm font-medium">{t("expenses.fuelReceiptShort")}</Label>
                    {selectedExpense.receipt_url ? (
                      <div className="flex items-center gap-2 mt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openStoredFile(selectedExpense.receipt_url)}
                          className="h-8"
                        >
                          <FileText className="h-4 w-4 mr-2" />
                          {t("expenses.viewReceipt")}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">{t("expenses.noReceiptUploaded")}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsViewDialogOpen(false)}>
              {t("buttons.close")}
            </Button>
            <Button onClick={() => {
              setIsViewDialogOpen(false);
              if (selectedExpense) handleEditExpense(selectedExpense);
            }}>
              {t("buttons.edit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Expense Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("expenses.editExpense")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{t("expenses.expenseType")}</Label>
              <Select 
                value={selectedExpenseType} 
                onValueChange={handleExpenseTypeChange}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("expenses.selectExpenseType")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Fuel">{t("expenses.categories.fuel")}</SelectItem>
                  <SelectItem value="Subsidy">{t("expenses.categories.subsidy")}</SelectItem>
                  <SelectItem value="Other">{t("expenses.categories.other")}</SelectItem>
                </SelectContent>
              </Select>
              {selectedExpenseType === "Other" && (
                <Input 
                  placeholder={t("expenses.specifyType")} 
                  value={customExpenseType} 
                  onChange={handleCustomExpenseTypeChange}
                  className="mt-2"
                />
              )}
            </div>
            {selectedExpenseType === "Fuel" ? (
              <>
                <div className="space-y-2">
                  <Label>Liters</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={editedLiters}
                    onChange={handleEditedLitersChange}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border bg-gray-50 p-3 text-sm">
                  <span className="text-muted-foreground">
                    Amount ({FUEL_PRICE_PER_LITER.toLocaleString()} Kz/L)
                  </span>
                  <span className="font-semibold">
                    {formatCurrency(editedExpenseData.amount || 0)}
                  </span>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Label>Amount</Label>
                <Input
                  name="amount"
                  type="number"
                  value={editedExpenseData.amount}
                  onChange={handleExpenseInputChange}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea 
                name="description" 
                value={editedExpenseData.description} 
                onChange={handleExpenseInputChange} 
                placeholder="Optional description..."
              />
            </div>
            
            {/* Fuel Receipt Upload Section */}
            {selectedExpenseType === "Fuel" && (
              <div className="space-y-2">
                <Label>{t("expenses.fuelReceipt")}</Label>
                <div className="space-y-2">
                  {/* Current Receipt Display */}
                  {currentReceiptUrl && !receiptFile && (
                    <div className="flex items-center justify-between p-2 bg-gray-50 rounded-md border">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-gray-500" />
                        <span className="text-sm text-gray-700">{t("expenses.currentReceipt")}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openStoredFile(currentReceiptUrl)}
                          className="h-7 w-7 p-0"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={removeCurrentReceipt}
                          className="h-7 w-7 p-0 text-red-500 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )}
                  
                  {/* New File Selected */}
                  {receiptFile && (
                    <div className="flex items-center justify-between p-2 bg-blue-50 rounded-md border border-blue-200">
                      <div className="flex items-center gap-2">
                        <Upload className="h-4 w-4 text-blue-500" />
                        <span className="text-sm text-blue-700">{receiptFile.name}</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={removeReceiptFile}
                        className="h-7 w-7 p-0 text-red-500 hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                  
                  {/* File Upload Input */}
                  {(!currentReceiptUrl || receiptFile) && (
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center hover:border-gray-400 transition-colors">
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={handleReceiptFileChange}
                        className="hidden"
                        id="receipt-upload-edit-expenses"
                      />
                      <label htmlFor="receipt-upload-edit-expenses" className="cursor-pointer">
                        <Upload className="h-8 w-8 mx-auto text-gray-400 mb-2" />
                                                    <p className="text-sm text-gray-600">
                              {receiptFile ? t("expenses.replaceReceipt") : t("expenses.uploadFuelReceipt")}
                            </p>
                            <p className="text-xs text-gray-400 mt-1">{t("expenses.receiptFileFormats")}</p>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>
              {t("buttons.cancel")}
            </Button>
            <Button onClick={handleUpdateExpense} disabled={isUpdating || isUploadingReceipt}>
              {(isUpdating || isUploadingReceipt) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isUploadingReceipt ? "Uploading..." : t("buttons.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Expense Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedExpense && (
                `This action cannot be undone. This will permanently delete the expense "${selectedExpense.category}" of ${formatCurrency(selectedExpense.amount)} from the report for ${selectedExpense.report.vehicle_plate} on ${format(parseISO(selectedExpense.report.report_date), "PPP")}.`
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("buttons.cancel")}</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleConfirmDelete} 
              disabled={isUpdating}
              className="bg-red-600 hover:bg-red-700"
            >
              {isUpdating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("buttons.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Download dialog */}
      <Dialog open={downloadDialogOpen} onOpenChange={setDownloadDialogOpen}>
        <DialogContent>
                     <DialogHeader>
             <DialogTitle>Download Expenses</DialogTitle>
             <DialogDescription>
               Select a date range to download expenses as Excel file.
             </DialogDescription>
           </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="downloadFrom">From Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant={"outline"}
                    className={cn(
                      "w-full justify-start text-left font-normal",
                      !downloadDateRange.from && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {downloadDateRange.from ? format(downloadDateRange.from, "PPP") : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar
                    mode="single"
                    selected={downloadDateRange.from}
                    onSelect={(date) => setDownloadDateRange(prev => ({ ...prev, from: date }))}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-2">
              <Label htmlFor="downloadTo">To Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant={"outline"}
                    className={cn(
                      "w-full justify-start text-left font-normal",
                      !downloadDateRange.to && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {downloadDateRange.to ? format(downloadDateRange.to, "PPP") : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar
                    mode="single"
                    selected={downloadDateRange.to}
                    onSelect={(date) => setDownloadDateRange(prev => ({ ...prev, to: date }))}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDownloadDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const from = downloadDateRange.from ? format(downloadDateRange.from, "yyyy-MM-dd") : undefined;
                const to = downloadDateRange.to ? format(downloadDateRange.to, "yyyy-MM-dd") : undefined;
                const filteredData = expenses.filter(e => {
                  const recordDate = new Date(e.report.report_date);
                  const isFromDate = from ? recordDate >= new Date(from) : true;
                  const isToDate = to ? recordDate <= new Date(to) : true;
                  return isFromDate && isToDate;
                });
                                 exportExpensesToExcel(filteredData, `expenses_${from || 'all'}_to_${to || 'all'}.xlsx`);
                setDownloadDialogOpen(false);
                toast({
                  title: "Download Started",
                  description: `Downloading ${filteredData.length} expenses...`
                });
              }}
            >
                             Download Excel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Standalone Expense Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={(open) => { setIsAddDialogOpen(open); if (!open) resetNewExpense(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Expense</DialogTitle>
            <DialogDescription>
              {newExpense.category
                ? "Assign this expense to a vehicle. It is recorded directly, without a daily report."
                : "First, choose the type of expense you want to add."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Step 1: choose the expense type */}
            <div className="space-y-2">
              <Label>{t("expenses.expenseType")}</Label>
              <Select
                value={newExpense.category}
                onValueChange={(value) => setNewExpense(prev => ({ ...prev, category: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("expenses.selectExpenseType")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Fuel">{t("expenses.categories.fuel")}</SelectItem>
                  <SelectItem value="Subsidy">{t("expenses.categories.subsidy")}</SelectItem>
                  <SelectItem value="Other">{t("expenses.categories.other")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Step 2: details (revealed once a type is chosen) */}
            {newExpense.category && (
              <>
                <div className="space-y-2">
                  <Label>Vehicle</Label>
                  <Select
                    value={newExpense.vehicle_id}
                    onValueChange={(value) => setNewExpense(prev => ({ ...prev, vehicle_id: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={vehicles.length ? "Select a vehicle" : "No vehicles available"} />
                    </SelectTrigger>
                    <SelectContent>
                      {vehicles.map((v) => (
                        <SelectItem key={v.id} value={v.id}>{v.plate}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Date</Label>
                    <Input
                      type="date"
                      value={newExpense.expense_date}
                      onChange={(e) => setNewExpense(prev => ({ ...prev, expense_date: e.target.value }))}
                    />
                  </div>
                  {newExpense.category === "Fuel" ? (
                    <div className="space-y-2">
                      <Label>Liters</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0"
                        value={newExpense.liters}
                        onChange={(e) => setNewExpense(prev => ({ ...prev, liters: e.target.value }))}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label>Amount</Label>
                      <Input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={newExpense.amount}
                        onChange={(e) => setNewExpense(prev => ({ ...prev, amount: e.target.value }))}
                      />
                    </div>
                  )}
                </div>

                {newExpense.category === "Fuel" && (
                  <div className="space-y-2">
                    <Label>Driver (Required)</Label>
                    <DriverPicker
                      employees={employees}
                      value={newExpense.driver_id}
                      onChange={(id) => setNewExpense(prev => ({ ...prev, driver_id: id }))}
                    />
                  </div>
                )}

                {newExpense.category === "Fuel" && (
                  <div className="flex items-center justify-between rounded-md border bg-gray-50 p-3 text-sm">
                    <span className="text-muted-foreground">
                      Amount ({FUEL_PRICE_PER_LITER.toLocaleString()} Kz/L)
                    </span>
                    <span className="font-semibold">
                      {formatCurrency((parseFloat(newExpense.liters) || 0) * FUEL_PRICE_PER_LITER)}
                    </span>
                  </div>
                )}

                {newExpense.category !== "Fuel" && (
                  <div className="space-y-2">
                    <Label>Route (optional)</Label>
                    <Input
                      placeholder="e.g. LUANDA - HUAMBO"
                      value={newExpense.route}
                      onChange={(e) => setNewExpense(prev => ({ ...prev, route: e.target.value }))}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Description</Label>
                  <Textarea
                    value={newExpense.description}
                    onChange={(e) => setNewExpense(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="Optional description..."
                  />
                </div>

                {/* Fuel Receipt Upload (required for fuel) */}
                {newExpense.category === "Fuel" && (
                  <div className="space-y-2">
                    <Label>{t("expenses.fuelReceipt")}</Label>
                    {newReceiptFile ? (
                      <div className="flex items-center justify-between p-2 bg-blue-50 rounded-md border border-blue-200">
                        <div className="flex items-center gap-2">
                          <Upload className="h-4 w-4 text-blue-500" />
                          <span className="text-sm text-blue-700">{newReceiptFile.name}</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setNewReceiptFile(null)}
                          className="h-7 w-7 p-0 text-red-500 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center hover:border-gray-400 transition-colors">
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => setNewReceiptFile(e.target.files?.[0] || null)}
                          className="hidden"
                          id="receipt-upload-add-expense"
                        />
                        <label htmlFor="receipt-upload-add-expense" className="cursor-pointer">
                          <Upload className="h-8 w-8 mx-auto text-gray-400 mb-2" />
                          <p className="text-sm text-gray-600">{t("expenses.uploadFuelReceipt")}</p>
                          <p className="text-xs text-gray-400 mt-1">{t("expenses.receiptFileFormats")}</p>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setIsAddDialogOpen(false); resetNewExpense(); }}>
              {t("buttons.cancel")}
            </Button>
            <Button
              onClick={handleCreateStandaloneExpense}
              disabled={!newExpense.category || isCreating || isUploadingReceipt}
            >
              {(isCreating || isUploadingReceipt) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isUploadingReceipt ? "Uploading..." : "Save Expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}