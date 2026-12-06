import { useEffect, useMemo } from "react";
import { useForm, Controller, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { assetCreateSchema } from "@infravault/shared";
import { api } from "@/lib/api";
import { fromGigabytes, gbToMb, mbToGb, toGigabytes } from "@/lib/utils";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import type { AssetRow, ReferenceItem } from "@/lib/types";

const formSchema = assetCreateSchema
  .omit({ diskBytes: true, memoryMb: true })
  .extend({
    diskGb: z.preprocess(
      (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
      z.number().min(0).optional(),
    ),
    memoryGb: z.preprocess(
      (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
      z.number().min(0).optional(),
    ),
    serverDetail: assetCreateSchema.shape.serverDetail.optional(),
    // HTML date inputs produce strings; the API schema coerces them to dates.
    purchaseDate: z.string().optional().nullable(),
    warrantyStart: z.string().optional().nullable(),
    warrantyEnd: z.string().optional().nullable(),
    supportExpiry: z.string().optional().nullable(),
    licenseExpiry: z.string().optional().nullable(),
    endOfLife: z.string().optional().nullable(),
  });

type FormValues = z.infer<typeof formSchema>;

interface AssetFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset?: AssetRow | null;
  defaultAssetTypeId?: string;
  defaultCategory?: string;
  onSaved: (asset: AssetRow) => void;
}

function dateInput(value: unknown): string | undefined {
  return typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : undefined;
}

const EMPTY: FormValues = {
  hostname: "",
  assetTag: undefined,
  displayName: undefined,
  assetTypeId: "",
  manufacturer: undefined,
  model: undefined,
  serialNumber: undefined,
  managementIp: undefined,
  primaryIp: undefined,
  operatingSystemId: null,
  osVersion: undefined,
  cpuModel: undefined,
  cpuCores: undefined,
  memoryGb: undefined,
  environmentId: null,
  locationId: null,
  datacenter: undefined,
  rackId: null,
  rackUnit: undefined,
  ownerName: undefined,
  ownerEmail: undefined,
  ownerPhone: undefined,
  businessApplication: undefined,
  assetCode: undefined,
  assetCategory: undefined,
  description: undefined,
  status: "active",
  source: "manual",
  serverDetail: undefined,
  diskGb: undefined,
};

export function AssetFormModal({ open, onOpenChange, asset, defaultAssetTypeId, defaultCategory, onSaved }: AssetFormModalProps) {
  const queryClient = useQueryClient();

  const assetTypes = useQuery({
    queryKey: ["reference", "asset-types"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/asset-types"),
    staleTime: 5 * 60_000,
  });
  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
  });
  const locations = useQuery({
    queryKey: ["reference", "locations"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/locations"),
    staleTime: 5 * 60_000,
  });
  const operatingSystems = useQuery({
    queryKey: ["reference", "operating-systems"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/operating-systems"),
    staleTime: 5 * 60_000,
  });

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(formSchema) as Resolver<FormValues>, defaultValues: EMPTY });

  const selectedAssetTypeId = watch("assetTypeId");
  const selectedType = useMemo(
    () => (assetTypes.data?.data ?? []).find((type) => type.id === selectedAssetTypeId),
    [assetTypes.data, selectedAssetTypeId],
  );
  const isPhysical = selectedType?.category === "physical_server";

  useEffect(() => {
    if (!open) return;
    const types = assetTypes.data?.data ?? [];
    const fallbackType =
      defaultAssetTypeId ?? (defaultCategory ? types.find((type) => type.category === defaultCategory)?.id : undefined);

    if (asset) {
      reset({
        ...EMPTY,
        hostname: asset.hostname,
        assetTag: asset.assetTag ?? undefined,
        displayName: asset.displayName ?? undefined,
        assetTypeId: asset.assetTypeId,
        manufacturer: asset.manufacturer ?? undefined,
        model: asset.model ?? undefined,
        serialNumber: asset.serialNumber ?? undefined,
        managementIp: asset.managementIp ?? undefined,
        primaryIp: asset.primaryIp ?? undefined,
        operatingSystemId: asset.operatingSystemId,
        osVersion: asset.osVersion ?? undefined,
        cpuModel: asset.cpuModel ?? undefined,
        cpuCores: asset.cpuCores ?? undefined,
        memoryGb: asset.memoryMb != null ? mbToGb(asset.memoryMb) ?? undefined : undefined,
        environmentId: asset.environmentId,
        locationId: asset.locationId,
        datacenter: asset.datacenter ?? undefined,
        rackId: asset.rackId,
        rackUnit: asset.rackUnit ?? undefined,
        ownerName: asset.ownerName ?? undefined,
        ownerEmail: asset.ownerEmail ?? undefined,
        ownerPhone: asset.ownerPhone ?? undefined,
        businessApplication: asset.businessApplication ?? undefined,
        assetCode: asset.assetCode ?? undefined,
        assetCategory: asset.assetCategory ?? undefined,
        purchaseDate: dateInput(asset.purchaseDate),
        purchasePrice: asset.purchasePrice != null ? Number(asset.purchasePrice) : undefined,
        currency: typeof asset.currency === "string" ? asset.currency : undefined,
        purchaseOrder: typeof asset.purchaseOrder === "string" ? asset.purchaseOrder : undefined,
        vendor: typeof asset.vendor === "string" ? asset.vendor : undefined,
        costCenter: typeof asset.costCenter === "string" ? asset.costCenter : undefined,
        warrantyStart: dateInput(asset.warrantyStart),
        warrantyEnd: dateInput(asset.warrantyEnd),
        supportContract: typeof asset.supportContract === "string" ? asset.supportContract : undefined,
        supportExpiry: dateInput(asset.supportExpiry),
        licenseType: typeof asset.licenseType === "string" ? asset.licenseType : undefined,
        licenseExpiry: dateInput(asset.licenseExpiry),
        endOfLife: dateInput(asset.endOfLife),
        description: asset.description ?? undefined,
        status: asset.status as FormValues["status"],
        source: asset.source as FormValues["source"],
        diskGb: asset.diskBytes ? Number(toGigabytes(asset.diskBytes)) : undefined,
        serverDetail: (asset.serverDetail as FormValues["serverDetail"]) ?? undefined,
      });
    } else {
      reset({ ...EMPTY, assetTypeId: fallbackType ?? "" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, asset, defaultAssetTypeId, defaultCategory]);

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        ...values,
        diskBytes: values.diskGb !== undefined ? fromGigabytes(values.diskGb) : undefined,
        memoryMb: values.memoryGb !== undefined ? gbToMb(values.memoryGb) : null,
        diskGb: undefined,
        memoryGb: undefined,
        serverDetail: isPhysical ? values.serverDetail : undefined,
      };
      if (asset) {
        return api.patch<{ data: AssetRow }>(`/assets/${asset.id}`, payload);
      }
      return api.post<{ data: AssetRow }>("/assets", payload);
    },
    onSuccess: async (response) => {
      toast.success(asset ? "Asset updated" : "Asset created");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["asset", response.data.id] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      onOpenChange(false);
      onSaved(response.data);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const selectedLocationId = watch("locationId");
  const rackOptions = useMemo(() => {
    const allLocations = locations.data?.data ?? [];
    const scoped = selectedLocationId
      ? allLocations.filter((location) => location.id === selectedLocationId)
      : allLocations;
    return scoped.flatMap((location) =>
      (location.racks ?? []).map((rack) => ({ value: rack.id, label: `${location.name} · ${rack.name}` })),
    );
  }, [locations.data, selectedLocationId]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={asset ? `Edit ${asset.displayName ?? asset.hostname}` : "Create asset"}
      description="Inventory records are the single source of truth for this asset across every module."
      size="xl"
      footer={
        <>
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="asset-form" loading={isSubmitting || mutation.isPending}>
            {asset ? "Save changes" : "Create asset"}
          </Button>
        </>
      }
    >
      <form id="asset-form" onSubmit={handleSubmit((values) => mutation.mutate(values))} className="space-y-6">
        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Identity</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Hostname" required error={errors.hostname?.message} className="lg:col-span-2">
              <Input {...register("hostname")} placeholder="srv-app-01.example.com" />
            </Field>
            <Field label="Asset tag" error={errors.assetTag?.message}>
              <Input {...register("assetTag")} placeholder="AST-0001" />
            </Field>
            <Field label="Display name" error={errors.displayName?.message}>
              <Input {...register("displayName")} placeholder="App Server 01" />
            </Field>
            <Field label="Asset type" required error={errors.assetTypeId?.message}>
              <Controller
                control={control}
                name="assetTypeId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    placeholder="Select asset type"
                    options={(assetTypes.data?.data ?? []).map((type) => ({ value: type.id, label: type.name }))}
                  />
                )}
              />
            </Field>
            <Field label="Status">
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select
                    value={field.value ?? "active"}
                    onValueChange={field.onChange}
                    options={["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"].map((value) => ({
                      value,
                      label: value.replace(/_/g, " "),
                    }))}
                  />
                )}
              />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Hardware</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Manufacturer">
              <Input {...register("manufacturer")} placeholder="Dell" />
            </Field>
            <Field label="Model">
              <Input {...register("model")} placeholder="PowerEdge R660" />
            </Field>
            <Field label="Serial number" error={errors.serialNumber?.message}>
              <Input {...register("serialNumber")} placeholder="SN123456" />
            </Field>
            <Field label="CPU model">
              <Input {...register("cpuModel")} placeholder="Intel Xeon Gold 6448Y" />
            </Field>
            <Field label="CPU cores" error={errors.cpuCores?.message}>
              <Input type="number" min={0} {...register("cpuCores")} />
            </Field>
            <Field label="Memory (GB)" error={errors.memoryGb?.message}>
              <Input type="number" min={0} step="0.5" {...register("memoryGb")} />
            </Field>
            <Field label="Disk capacity (GB)" error={errors.diskGb?.message}>
              <Input type="number" min={0} step="1" {...register("diskGb")} />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Placement and ownership</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Environment">
              <Controller
                control={control}
                name="environmentId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    placeholder="Unassigned"
                    options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))}
                  />
                )}
              />
            </Field>
            <Field label="Location">
              <Controller
                control={control}
                name="locationId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    placeholder="Unassigned"
                    options={(locations.data?.data ?? []).map((location) => ({ value: location.id, label: `${location.name} (${location.code})` }))}
                  />
                )}
              />
            </Field>
            <Field label="Rack">
              <Controller
                control={control}
                name="rackId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    placeholder="Unassigned"
                    options={rackOptions}
                  />
                )}
              />
            </Field>
            <Field label="Rack unit">
              <Input {...register("rackUnit")} placeholder="U12" />
            </Field>
            <Field label="Datacenter">
              <Input {...register("datacenter")} placeholder="DC1" />
            </Field>
            <Field label="Business application">
              <Input {...register("businessApplication")} placeholder="PAYROLL" />
            </Field>
            <Field label="Code" hint="Searchable short code, e.g. LCS">
              <Input {...register("assetCode")} placeholder="LCS" />
            </Field>
            <Field label="Category" hint="Searchable grouping label">
              <Input {...register("assetCategory")} placeholder="Line of Business" />
            </Field>
            <Field label="Owner name">
              <Input {...register("ownerName")} placeholder="Platform Engineering" />
            </Field>
            <Field label="Owner email" error={errors.ownerEmail?.message}>
              <Input type="email" {...register("ownerEmail")} placeholder="owner@example.com" />
            </Field>
            <Field label="Owner phone">
              <Input {...register("ownerPhone")} placeholder="+65 6000 1000" />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Network and operating system</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Primary IP" error={errors.primaryIp?.message}>
              <Input {...register("primaryIp")} placeholder="10.0.0.10" />
            </Field>
            <Field label="Management IP" error={errors.managementIp?.message}>
              <Input {...register("managementIp")} placeholder="10.0.0.11" />
            </Field>
            <Field label="Operating system">
              <Controller
                control={control}
                name="operatingSystemId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    placeholder="Not recorded"
                    options={(operatingSystems.data?.data ?? []).map((os) => ({
                      value: os.id,
                      label: `${os.name} ${os.version}`,
                    }))}
                  />
                )}
              />
            </Field>
            <Field label="OS version override">
              <Input {...register("osVersion")} placeholder="24.04 LTS" />
            </Field>
          </div>
        </section>

        {isPhysical ? (
          <section>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Physical server detail</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Form factor">
                <Input {...register("serverDetail.formFactor")} placeholder="2U Rack" />
              </Field>
              <Field label="CPU sockets">
                <Input type="number" min={0} {...register("serverDetail.cpuSockets")} />
              </Field>
              <Field label="CPU threads">
                <Input type="number" min={0} {...register("serverDetail.cpuThreads")} />
              </Field>
              <Field label="RAID controller">
                <Input {...register("serverDetail.raidController")} placeholder="PERC H755" />
              </Field>
              <Field label="BIOS version">
                <Input {...register("serverDetail.biosVersion")} placeholder="2.19.1" />
              </Field>
              <Field label="Out-of-band type">
                <Input {...register("serverDetail.iloType")} placeholder="iDRAC9" />
              </Field>
              <Field label="Out-of-band IP">
                <Input {...register("serverDetail.iloIp")} placeholder="10.0.0.99" />
              </Field>
              <Field label="Power state">
                <Input {...register("serverDetail.powerState")} placeholder="powered_on" />
              </Field>
            </div>
          </section>
        ) : null}

        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Lifecycle and commercial</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Vendor">
              <Input {...register("vendor")} placeholder="Dell Technologies" />
            </Field>
            <Field label="Purchase date">
              <Input type="date" {...register("purchaseDate")} />
            </Field>
            <Field label="Purchase price">
              <Input type="number" step="0.01" min={0} {...register("purchasePrice")} placeholder="12500.00" />
            </Field>
            <Field label="Currency">
              <Input {...register("currency")} maxLength={3} placeholder="USD" />
            </Field>
            <Field label="Purchase order">
              <Input {...register("purchaseOrder")} placeholder="PO-2026-0042" />
            </Field>
            <Field label="Cost centre">
              <Input {...register("costCenter")} placeholder="CC-1100" />
            </Field>
            <Field label="Warranty start">
              <Input type="date" {...register("warrantyStart")} />
            </Field>
            <Field label="Warranty end">
              <Input type="date" {...register("warrantyEnd")} />
            </Field>
            <Field label="Support contract">
              <Input {...register("supportContract")} placeholder="ProSupport Plus" />
            </Field>
            <Field label="Support expiry">
              <Input type="date" {...register("supportExpiry")} />
            </Field>
            <Field label="Licence type">
              <Input {...register("licenseType")} placeholder="Windows Server Datacenter" />
            </Field>
            <Field label="Licence expiry">
              <Input type="date" {...register("licenseExpiry")} />
            </Field>
            <Field label="End of life">
              <Input type="date" {...register("endOfLife")} />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Notes</h3>
          <Field label="Description">
            <Textarea rows={3} {...register("description")} placeholder="Purpose, configuration notes, support information…" />
          </Field>
        </section>

        {asset ? (
          <p className="text-[11px] text-slate-400">
            Last updated {new Date(asset.updatedAt).toLocaleString()} · Source {asset.source}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
