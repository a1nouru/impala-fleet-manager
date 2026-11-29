"use client";

import { MobileFold } from "@/components/mobile/fold"
import { useState, useEffect } from "react";
import { signStoredUrls } from "@/lib/storage-url";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import {
  Loader2,
  PlusCircle,
  Edit,
  Trash2,
  AlertTriangle,
  DollarSign,
  Users,
  TrendingDown,
  Calculator,
  CalendarIcon,
  Upload,
  X,
  FileText,
  ExternalLink
} from "lucide-react";
import { toast } from "@/components/ui/use-toast";
import { format, parseISO, startOfMonth, endOfMonth } from "date-fns";
import { cn } from "@/lib/utils";
import { hrService, VehicleDamage, Employee, DamageSummary } from "@/services/hrService";
import { vehicleService } from "@/services/vehicleService";
import { useTranslation } from "@/hooks/useTranslation";

// Helper to format currency
const formatCurrency = (value: number) => {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "AOA",
  });
};

interface Vehicle {
  id: string;
  plate: string;
}

export default function VehicleDamagesPage() {
  const { t } = useTranslation('hr');
  const [damages, setDamages] = useState<VehicleDamage[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [summary, setSummary] = useState<DamageSummary>({
    total_damages_value: 0,
    total_deductions_this_month: 0,
    active_damages_count: 0,
    employees_with_damages_count: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hrTablesExist, setHrTablesExist] = useState(true);

  // Dialog states
  const [newDamageDialogOpen, setNewDamageDialogOpen] = useState(false);
  const [editDamageDialogOpen, setEditDamageDialogOpen] = useState(false);
  const [editingDamage, setEditingDamage] = useState<VehicleDamage | null>(null);
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [damageToDelete, setDamageToDelete] = useState<VehicleDamage | null>(null);

  // Date filter states
  const [dateFilter, setDateFilter] = useState<{
    from: Date | undefined;
    to: Date | undefined;
  }>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });

  // Form states
  const [newDamage, setNewDamage] = useState({
    employee_id: "",
    vehicle_id: "",
    damage_description: "",
    total_damage_cost: 0,
    monthly_deduction_amount: 0, // Changed from percentage to fixed amount
    damage_date: format(new Date(), "yyyy-MM-dd"),
  });

  const [editedDamage, setEditedDamage] = useState({
    employee_id: "",
    vehicle_id: "",
    damage_description: "",
    total_damage_cost: 0,
    monthly_deduction_amount: 0, // Changed from percentage to fixed amount
    damage_date: "",
  });

  // File upload state
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [editUploadedFiles, setEditUploadedFiles] = useState<File[]>([]);

  const fetchData = async () => {
    try {
      setIsLoading(true);
      console.log("🔄 Starting HR data fetch...");

      // Fetch data sequentially to better debug issues
      const tablesExist = await hrService.checkTablesExist();
      setHrTablesExist(tablesExist);
      if (!tablesExist) {
        setIsLoading(false);
        return;
      }

      console.log("📋 Fetching employees...");
      const employeesData = await hrService.getActiveEmployees();
      console.log("✅ Employees fetched:", employeesData.length);

      console.log("🚗 Fetching vehicles...");
      const vehiclesData = await vehicleService.getVehicles();
      console.log("✅ Vehicles fetched:", vehiclesData.length);

      console.log("⚠️ Fetching damage summary...");
      const summaryData = await hrService.getCurrentMonthDamageSummary();
      console.log("✅ Summary fetched:", summaryData);

      console.log("🔧 Fetching vehicle damages...");
      const damagesData = await hrService.getVehicleDamages();
      console.log("✅ Damages fetched:", damagesData.length);

      setEmployees(employeesData);
      setVehicles(vehiclesData || []);
      setSummary(summaryData);
      setDamages(damagesData);

      console.log("🎉 All HR data loaded successfully");
    } catch (error) {
      console.error("❌ Error fetching HR data:", error);
      toast({
        title: "❌ Error",
        description: `Failed to load HR data: ${error.message || error}`,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Form handlers
  const handleInputChange = (field: string, value: string | number) => {
    setNewDamage(prev => ({
      ...prev,
      [field]: field.includes('cost') || field.includes('amount') ? Number(value) || 0 : value
    }));
  };

  const handleEditInputChange = (field: string, value: string | number) => {
    setEditedDamage(prev => ({
      ...prev,
      [field]: field.includes('cost') || field.includes('amount') ? Number(value) || 0 : value
    }));
  };

  const resetForm = () => {
    setNewDamage({
      employee_id: "",
      vehicle_id: "",
      damage_description: "",
      total_damage_cost: 0,
      monthly_deduction_amount: 0,
      damage_date: format(new Date(), "yyyy-MM-dd"),
    });
    setUploadedFiles([]);
  };

  // File upload handlers
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    setUploadedFiles(prev => [...prev, ...files]);
  };

  const handleEditFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    setEditUploadedFiles(prev => [...prev, ...files]);
  };

  const removeFile = (index: number, isEdit: boolean = false) => {
    if (isEdit) {
      setEditUploadedFiles(prev => prev.filter((_, i) => i !== index));
    } else {
      setUploadedFiles(prev => prev.filter((_, i) => i !== index));
    }
  };

  const handleSubmit = async () => {
    if (!newDamage.employee_id || !newDamage.vehicle_id || !newDamage.damage_description || newDamage.total_damage_cost <= 0) {
      toast({
        title: "❌ " + t("messages.validationError"),
        description: t("messages.fillAllFields"),
        variant: "destructive",
      });
      return;
    }

    if (newDamage.monthly_deduction_amount <= 0 || newDamage.monthly_deduction_amount > newDamage.total_damage_cost) {
      toast({
        title: "❌ " + t("messages.validationError"),
        description: t("messages.deductionAmountRange"),
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await hrService.createVehicleDamage(newDamage);
      toast({
        title: "✅ " + t("messages.success"),
        description: t("messages.damageCreated"),
      });
      setNewDamageDialogOpen(false);
      resetForm();
      fetchData(); // Refresh data
    } catch (error) {
      toast({
        title: "❌ " + t("messages.error"),
        description: t("messages.createFailed"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditClick = (damage: VehicleDamage) => {
    setEditingDamage(damage);
    setEditedDamage({
      employee_id: damage.employee_id,
      vehicle_id: damage.vehicle_id,
      damage_description: damage.damage_description,
      total_damage_cost: damage.total_damage_cost,
      monthly_deduction_amount: damage.monthly_deduction_amount,
      damage_date: damage.damage_date,
    });
    setEditDamageDialogOpen(true);
  };

  const handleUpdateDamage = async () => {
    if (!editingDamage) return;

    if (editedDamage.monthly_deduction_amount <= 0 || editedDamage.monthly_deduction_amount > editedDamage.total_damage_cost) {
      toast({
        title: "❌ " + t("messages.validationError"),
        description: t("messages.deductionAmountRange"),
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await hrService.updateVehicleDamage(editingDamage.id, editedDamage);
      toast({
        title: "✅ " + t("messages.success"),
        description: t("messages.damageUpdated"),
      });
      setEditDamageDialogOpen(false);
      fetchData(); // Refresh data
    } catch (error) {
      toast({
        title: "❌ " + t("messages.error"),
        description: t("messages.updateFailed"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (damage: VehicleDamage) => {
    setDamageToDelete(damage);
    setDeleteConfirmationOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!damageToDelete) return;
    setIsSubmitting(true);
    try {
      await hrService.deleteVehicleDamage(damageToDelete.id);
      toast({
        title: "✅ Success",
        description: "Damage entry deleted successfully.",
      });
      fetchData(); // Refresh data
    } catch (error) {
      toast({
        title: "❌ Error",
        description: "Failed to delete damage entry.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
      setDeleteConfirmationOpen(false);
      setDamageToDelete(null);
    }
  };

  const handleViewDocuments = async (damage: VehicleDamage) => {
    if (!damage.document_urls || damage.document_urls.length === 0) {
      toast({
        title: "No Documents",
        description: "No documents have been uploaded for this damage entry.",
        variant: "default",
      });
      return;
    }

    // Buckets are private: mint fresh signed URLs before opening tabs.
    const signedUrls = await signStoredUrls(damage.document_urls);
    signedUrls.forEach((url) => {
      if (url) window.open(url, '_blank');
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
          <h1 className="max-sm:sr-only text-xl sm:text-2xl font-semibold text-gray-800 flex items-center gap-2 min-w-0 break-words">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            {t("vehicleDamages.title")}
          </h1>
          <Badge variant="outline" className="whitespace-nowrap">{damages.length} {t("vehicleDamages.totalEntries")}</Badge>
        </div>

        <Dialog open={newDamageDialogOpen} onOpenChange={setNewDamageDialogOpen}>
          <DialogTrigger asChild>
            <Button className="bg-black hover:bg-gray-800 text-white w-full sm:w-auto shrink-0">
              <PlusCircle className="h-4 w-4 mr-2" />
              {t("vehicleDamages.logDamage")}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle>{t("vehicleDamages.logVehicleDamage")}</DialogTitle>
              <DialogDescription>
                {t("vehicleDamages.recordNewDamage")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.employeeDriver")}</Label>
                  <Select value={newDamage.employee_id} onValueChange={(value) => handleInputChange("employee_id", value)}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={t("vehicleDamages.selectEmployee")} />
                    </SelectTrigger>
                    <SelectContent>
                      {employees.map((employee) => (
                        <SelectItem key={employee.id} value={employee.id}>
                          {employee.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.vehicle")}</Label>
                  <Select value={newDamage.vehicle_id} onValueChange={(value) => handleInputChange("vehicle_id", value)}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={t("vehicleDamages.selectVehicle")} />
                    </SelectTrigger>
                    <SelectContent>
                      {vehicles.map((vehicle) => (
                        <SelectItem key={vehicle.id} value={vehicle.id}>
                          {vehicle.plate}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.damageDescription")}</Label>
                <Textarea
                  value={newDamage.damage_description}
                  onChange={(e) => handleInputChange("damage_description", e.target.value)}
                  placeholder={t("vehicleDamages.describeDamage")}
                  rows={3}
                  className="resize-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.totalDamageCost")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newDamage.total_damage_cost === 0 ? "" : newDamage.total_damage_cost}
                    onChange={(e) => handleInputChange("total_damage_cost", e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.monthlyDeductionAmount")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newDamage.monthly_deduction_amount === 0 ? "" : newDamage.monthly_deduction_amount}
                    onChange={(e) => handleInputChange("monthly_deduction_amount", e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              </div>
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.damageDate")}</Label>
                <Input
                  type="date"
                  className="w-full"
                  value={newDamage.damage_date}
                  onChange={(e) => handleInputChange("damage_date", e.target.value)}
                />
              </div>

              {/* Document Upload Section */}
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.uploadDocuments")}</Label>
                <div className="border-2 border-dashed border-gray-300 rounded-lg p-4">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Upload className="h-8 w-8 text-gray-400 shrink-0" />
                    <div className="text-center min-w-0">
                      <Label htmlFor="damage-files" className="justify-center cursor-pointer text-sm text-blue-600 hover:text-blue-500 break-words">
                        {t("vehicleDamages.clickToUpload")}
                      </Label>
                      <p className="text-xs text-gray-500 mt-1 break-words">
                        {t("vehicleDamages.uploadPhotosReceipts")}
                      </p>
                    </div>
                    <Input
                      id="damage-files"
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                {/* Display uploaded files */}
                {uploadedFiles.length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-sm">{t("vehicleDamages.uploadedFiles")}</Label>
                    <div className="space-y-1">
                      {uploadedFiles.map((file, index) => (
                        <div key={index} className="flex items-center justify-between gap-2 bg-gray-50 p-2 rounded min-w-0">
                          <span className="text-sm truncate min-w-0">{file.name}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeFile(index)}
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewDamageDialogOpen(false)}>
                {t("vehicleDamages.cancel")}
              </Button>
              <Button onClick={handleSubmit} disabled={isSubmitting} className="bg-black hover:bg-gray-800 text-white">
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("vehicleDamages.logDamage")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Database Setup Warning */}
      {!hrTablesExist && !isLoading && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="pt-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-500 mt-0.5 flex-shrink-0" />
              <div className="min-w-0 break-words">
                <h3 className="font-medium text-amber-800">{t("messages.hrSystemSetup")}</h3>
                <p className="text-sm text-amber-700 mt-1">
                  {t("messages.hrDatabaseNotCreated")}
                </p>
                <ol className="text-sm text-amber-700 mt-2 list-decimal list-inside space-y-1">
                  <li className="break-all"><code className="bg-amber-100 px-1 rounded">20241221000000_create_hr_tables.sql</code></li>
                  <li className="break-all"><code className="bg-amber-100 px-1 rounded">20241221000001_insert_employee_data.sql</code></li>
                  <li className="break-all"><code className="bg-amber-100 px-1 rounded">20241221000002_create_hr_functions.sql</code></li>
                </ol>
                <p className="text-xs text-amber-600 mt-2">
                  {t("messages.afterMigrations")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Date Filter */}
      <MobileFold label="Date range">
      <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4 sm:flex-wrap">
              <div className="max-sm:hidden flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 shrink-0" />
                <Label className="break-words">{t("filters.filterByDateRange")}</Label>
              </div>
  
              <div className="flex items-center gap-2 min-w-0">
                <Label className="shrink-0">{t("filters.from")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant={"outline"}
                      className={cn(
                        "flex-1 min-w-0 sm:flex-none sm:w-[140px] justify-start text-left font-normal",
                        !dateFilter.from && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dateFilter.from ? format(dateFilter.from, "MMM dd") : t("filters.pickDate")}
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
  
              <div className="flex items-center gap-2 min-w-0">
                <Label className="shrink-0">{t("filters.to")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant={"outline"}
                      className={cn(
                        "flex-1 min-w-0 sm:flex-none sm:w-[140px] justify-start text-left font-normal",
                        !dateFilter.to && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dateFilter.to ? format(dateFilter.to, "MMM dd") : t("filters.pickDate")}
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
  
              <Button
                variant="ghost"
                size="sm"
                className="w-full sm:w-auto"
                onClick={() => {
                  setDateFilter({
                    from: startOfMonth(new Date()),
                    to: endOfMonth(new Date()),
                  });
                }}
              >
                {t("filters.resetToCurrentMonth")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </MobileFold>

      {/* Summary Cards */}
      <div className="kpi-strip grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("summary.totalDamagesValue")}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold whitespace-nowrap tabular-nums">{formatCurrency(summary.total_damages_value)}</div>
            <p className="text-xs text-muted-foreground">{t("summary.thisMonth")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("summary.monthlyDeductions")}</CardTitle>
            <TrendingDown className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold text-yellow-600 whitespace-nowrap tabular-nums">{formatCurrency(summary.total_deductions_this_month)}</div>
            <p className="text-xs text-muted-foreground">{t("summary.toBeDeductedThisMonth")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("summary.activeDamages")}</CardTitle>
            <AlertTriangle className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.active_damages_count}</div>
            <p className="text-xs text-muted-foreground">{t("summary.unpaidDamageEntries")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("summary.affectedEmployees")}</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.employees_with_damages_count}</div>
            <p className="text-xs text-muted-foreground">{t("summary.employeesWithDamages")}</p>
          </CardContent>
        </Card>
      </div>

      {/* Damages Table */}
      <Card>
        <CardContent className="px-2 sm:px-6">
          {isLoading ? (
            <div className="flex justify-center items-center h-64">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : damages.length > 0 ? (
            <Table className="min-w-[900px]">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("table.date")}</TableHead>
                  <TableHead>{t("table.employee")}</TableHead>
                  <TableHead>{t("table.vehicle")}</TableHead>
                  <TableHead>{t("table.description")}</TableHead>
                  <TableHead className="text-right">{t("table.totalCost")}</TableHead>
                  <TableHead className="text-right">{t("table.deductionAmount")}</TableHead>
                  <TableHead className="text-right">{t("table.remaining")}</TableHead>
                  <TableHead>{t("table.status")}</TableHead>
                  <TableHead className="text-center">{t("table.documents")}</TableHead>
                  <TableHead className="text-right">{t("table.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {damages.map((damage) => (
                  <TableRow key={damage.id}>
                    <TableCell>{format(parseISO(damage.damage_date), "PP")}</TableCell>
                    <TableCell>{damage.employees?.nome}</TableCell>
                    <TableCell>{damage.vehicles?.plate}</TableCell>
                    <TableCell className="max-w-[240px] truncate">{damage.damage_description}</TableCell>
                    <TableCell className="text-right">{formatCurrency(damage.total_damage_cost)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(damage.monthly_deduction_amount)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(damage.remaining_balance)}</TableCell>
                    <TableCell>
                      <Badge variant={damage.is_fully_paid ? "default" : "destructive"}>
                        {damage.is_fully_paid ? t("table.paid") : t("table.pending")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      {damage.document_urls && damage.document_urls.length > 0 ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-blue-600 hover:text-blue-700"
                          onClick={() => handleViewDocuments(damage)}
                          title={`View ${damage.document_urls.length} document(s)`}
                        >
                          <FileText className="h-4 w-4" />
                        </Button>
                      ) : (
                        <span className="text-muted-foreground text-sm">-</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => handleEditClick(damage)}>
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-red-500 hover:text-red-600"
                          onClick={() => handleDeleteClick(damage)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              <AlertTriangle className="h-12 w-12 mx-auto mb-4 text-gray-400" />
              <p className="text-lg font-medium">{t("messages.noDamageEntries")}</p>
              <p className="text-sm">{t("messages.startLogging")}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Damage Dialog */}
      {editingDamage && (
        <Dialog open={editDamageDialogOpen} onOpenChange={setEditDamageDialogOpen}>
          <DialogContent className="sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle>{t("vehicleDamages.editDamageEntry")}</DialogTitle>
              <DialogDescription>
                {t("vehicleDamages.updateDamageDetails")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.employeeDriver")}</Label>
                  <Select value={editedDamage.employee_id} onValueChange={(value) => handleEditInputChange("employee_id", value)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {employees.map((employee) => (
                        <SelectItem key={employee.id} value={employee.id}>
                          {employee.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.vehicle")}</Label>
                  <Select value={editedDamage.vehicle_id} onValueChange={(value) => handleEditInputChange("vehicle_id", value)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {vehicles.map((vehicle) => (
                        <SelectItem key={vehicle.id} value={vehicle.id}>
                          {vehicle.plate}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.damageDescription")}</Label>
                <Textarea
                  value={editedDamage.damage_description}
                  onChange={(e) => handleEditInputChange("damage_description", e.target.value)}
                  rows={3}
                  className="resize-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.totalDamageCost")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editedDamage.total_damage_cost === 0 ? "" : editedDamage.total_damage_cost}
                    onChange={(e) => handleEditInputChange("total_damage_cost", e.target.value)}
                  />
                </div>
                <div className="space-y-2 min-w-0">
                  <Label className="break-words">{t("vehicleDamages.monthlyDeductionAmount")}</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editedDamage.monthly_deduction_amount === 0 ? "" : editedDamage.monthly_deduction_amount}
                    onChange={(e) => handleEditInputChange("monthly_deduction_amount", e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              </div>
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.damageDate")}</Label>
                <Input
                  type="date"
                  className="w-full"
                  value={editedDamage.damage_date}
                  onChange={(e) => handleEditInputChange("damage_date", e.target.value)}
                />
              </div>

              {/* Document Upload Section */}
              <div className="space-y-2 min-w-0">
                <Label className="break-words">{t("vehicleDamages.uploadDocuments")}</Label>
                <div className="border-2 border-dashed border-gray-300 rounded-lg p-4">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Upload className="h-8 w-8 text-gray-400 shrink-0" />
                    <div className="text-center min-w-0">
                      <Label htmlFor="edit-damage-files" className="justify-center cursor-pointer text-sm text-blue-600 hover:text-blue-500 break-words">
                        {t("vehicleDamages.clickToUpload")}
                      </Label>
                      <p className="text-xs text-gray-500 mt-1 break-words">
                        {t("vehicleDamages.uploadPhotosReceipts")}
                      </p>
                    </div>
                    <Input
                      id="edit-damage-files"
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx"
                      onChange={handleEditFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                {/* Display uploaded files */}
                {editUploadedFiles.length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-sm">{t("vehicleDamages.uploadedFiles")}</Label>
                    <div className="space-y-1">
                      {editUploadedFiles.map((file, index) => (
                        <div key={index} className="flex items-center justify-between gap-2 bg-gray-50 p-2 rounded min-w-0">
                          <span className="text-sm truncate min-w-0">{file.name}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeFile(index, true)}
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditDamageDialogOpen(false)}>
                {t("vehicleDamages.cancel")}
              </Button>
              <Button onClick={handleUpdateDamage} disabled={isSubmitting} className="bg-black hover:bg-gray-800 text-white">
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("vehicleDamages.updateDamage")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteConfirmationOpen} onOpenChange={setDeleteConfirmationOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("vehicleDamages.deleteConfirmation")}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {damageToDelete && t("vehicleDamages.deleteWarning", {
                employeeName: damageToDelete.employees?.nome ?? "",
                vehiclePlate: damageToDelete.vehicles?.plate ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("vehicleDamages.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm} disabled={isSubmitting} className="bg-red-600 hover:bg-red-700">
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("vehicleDamages.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
