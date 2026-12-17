export const NO_TRANSFER_SUPPORTED_PACKAGE_TYPES = new Set([
  "AQUATHRILL",
  "JETSKI",
  "ATV",
  "BUGGY",
  "SIREY_ELEPHANTS",
  "TOUR_PACKAGE",
  "CATAMARAN",
]);

export const isNoTransferSupportedEditorType = (editorType: unknown): boolean => {
  if (editorType === undefined || editorType === null) return true;
  if (typeof editorType !== "string") return false;
  const normalized = editorType.trim().toUpperCase();
  if (!normalized) return true;
  return NO_TRANSFER_SUPPORTED_PACKAGE_TYPES.has(normalized);
};

export type PickupTransferType = "FREE" | "PAID" | "PRIVATE";

export type BookingTransferMode = "STANDARD_PICKUP" | "PRIVATE_TRANSFER" | "NO_TRANSFER";

export interface MeetingPointConfig {
  name: string;
  address: string;
  googleMapsUrl: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface PackageTransferSettings {
  allowNoTransferNeeded: boolean;
  meetingPoint?: MeetingPointConfig | null;
}

export interface PickupAssignmentExtra {
  zoneNameOverride?: string | null;
  transferType?: PickupTransferType | null;
}

export interface BookingTransferSnapshot {
  transferMode: BookingTransferMode;
  pickupZoneId: string | null;
  pickupZoneName: string | null;
  pickupTime: string | null;
  departureSession?: string | null;
  appliedTransferPrice: number;
  currency: string;
  meetingPoint: MeetingPointConfig | null;
}

const VALID_TRANSFER_TYPES = new Set<PickupTransferType>(["FREE", "PAID", "PRIVATE"]);

export const isValidPickupTimeString = (value: unknown): boolean => {
  if (value === null || value === undefined || value === "") return true;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 60) return false;
  // Accept flexible human-readable schedules like "08:00 AM", "07:40 - 08:00", "13:30", "08:00–08:15"
  return /^[\d]{1,2}:[\d]{2}(\s?(AM|PM))?(\s?[-–—to]+\s?[\d]{1,2}:[\d]{2}(\s?(AM|PM))?)?$/i.test(
    trimmed
  );
};

export const isValidGoogleMapsUrl = (value: unknown): boolean => {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

export const normalizeMeetingPoint = (raw: unknown): MeetingPointConfig | null => {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const address = typeof obj.address === "string" ? obj.address.trim() : "";
  const googleMapsUrl = typeof obj.googleMapsUrl === "string" ? obj.googleMapsUrl.trim() : "";
  const latRaw = obj.latitude;
  const lngRaw = obj.longitude;
  const latitude =
    latRaw === null || latRaw === undefined || latRaw === ""
      ? null
      : Number(latRaw);
  const longitude =
    lngRaw === null || lngRaw === undefined || lngRaw === ""
      ? null
      : Number(lngRaw);

  if (!name && !address && !googleMapsUrl && latitude === null && longitude === null) {
    return null;
  }
  return {
    name,
    address,
    googleMapsUrl,
    latitude: latitude !== null && Number.isFinite(latitude) ? latitude : null,
    longitude: longitude !== null && Number.isFinite(longitude) ? longitude : null,
  };
};

export const extractTransferSettings = (
  metadata: Record<string, unknown> | null | undefined
): PackageTransferSettings => {
  const raw = metadata?.transferSettings;
  if (!raw || typeof raw !== "object") {
    return { allowNoTransferNeeded: false, meetingPoint: null };
  }
  const obj = raw as Record<string, unknown>;
  return {
    allowNoTransferNeeded: Boolean(obj.allowNoTransferNeeded),
    meetingPoint: normalizeMeetingPoint(obj.meetingPoint),
  };
};

export const extractPickupAssignmentExtras = (
  metadata: Record<string, unknown> | null | undefined
): Record<string, PickupAssignmentExtra> => {
  const raw = metadata?.pickupAssignmentExtras;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, PickupAssignmentExtra>;
};

export const resolveTransferTypeForZone = (zone: {
  transferType?: PickupTransferType | null;
  surchargeAmount?: number | null;
  hasPrivateTransfer?: boolean | null;
  privateTransferCharge?: number | null;
}): PickupTransferType => {
  if (zone.transferType && VALID_TRANSFER_TYPES.has(zone.transferType)) {
    return zone.transferType;
  }
  const surcharge = Number(zone.surchargeAmount ?? 0);
  if (surcharge > 0) return "PAID";
  return "FREE";
};

export const validatePickupAndTransferConfig = (
  draftData: Record<string, any>,
  options: { strictForPublish?: boolean } = {}
): string[] => {
  const errors: string[] = [];
  const meta = (draftData.metadata && typeof draftData.metadata === "object"
    ? draftData.metadata
    : {}) as Record<string, unknown>;

  // 1. Validate custom package-specific pickupZones
  if (Array.isArray(draftData.pickupZones)) {
    for (let i = 0; i < draftData.pickupZones.length; i++) {
      const z = draftData.pickupZones[i];
      if (!z || typeof z !== "object") continue;
      const label = (typeof z.zoneName === "string" && z.zoneName.trim()) || `Custom pickup location #${i + 1}`;
      if (!z.zoneName || typeof z.zoneName !== "string" || !z.zoneName.trim()) {
        errors.push(`Custom pickup location #${i + 1} requires a location name`);
      }
      if (z.morningPickupTime && !isValidPickupTimeString(z.morningPickupTime)) {
        errors.push(`${label}: invalid morning pickup time format`);
      }
      if (z.afternoonPickupTime && !isValidPickupTimeString(z.afternoonPickupTime)) {
        errors.push(`${label}: invalid afternoon pickup time format`);
      }
      if (z.surchargeAmount !== undefined && z.surchargeAmount !== null) {
        const s = Number(z.surchargeAmount);
        if (!Number.isFinite(s) || s < 0) {
          errors.push(`${label}: transfer surcharge cannot be negative`);
        }
      }
      if (z.privateTransferCharge !== undefined && z.privateTransferCharge !== null) {
        const p = Number(z.privateTransferCharge);
        if (!Number.isFinite(p) || p < 0) {
          errors.push(`${label}: private transfer price cannot be negative`);
        }
      }
      if (z.transferType === "PAID" && Number(z.surchargeAmount ?? 0) <= 0) {
        errors.push(`${label}: Paid Transfer requires a surcharge greater than 0 THB`);
      }
      if (z.transferType === "PRIVATE" && Number(z.privateTransferCharge ?? 0) <= 0) {
        errors.push(`${label}: Private Transfer requires a price greater than 0 THB`);
      }
    }
  }

  // 3. Validate shared pickupAssignments overrides
  const extras = extractPickupAssignmentExtras(meta);
  if (Array.isArray(draftData.pickupAssignments)) {
    for (let i = 0; i < draftData.pickupAssignments.length; i++) {
      const a = draftData.pickupAssignments[i];
      if (!a || typeof a !== "object") continue;
      if (a.morningPickupTimeOverride && !isValidPickupTimeString(a.morningPickupTimeOverride)) {
        errors.push(`Pickup zone override #${i + 1}: invalid morning pickup time format`);
      }
      if (a.afternoonPickupTimeOverride && !isValidPickupTimeString(a.afternoonPickupTimeOverride)) {
        errors.push(`Pickup zone override #${i + 1}: invalid afternoon pickup time format`);
      }
      if (a.surchargeOverride !== undefined && a.surchargeOverride !== null) {
        const s = Number(a.surchargeOverride);
        if (!Number.isFinite(s) || s < 0) {
          errors.push(`Pickup zone override #${i + 1}: transfer surcharge cannot be negative`);
        }
      }
      if (a.privateTransferChargeOverride !== undefined && a.privateTransferChargeOverride !== null) {
        const p = Number(a.privateTransferChargeOverride);
        if (!Number.isFinite(p) || p < 0) {
          errors.push(`Pickup zone override #${i + 1}: private transfer price cannot be negative`);
        }
      }
      const extra = a.pickupZoneId ? extras[a.pickupZoneId] : undefined;
      if (extra?.transferType === "PAID" && a.surchargeOverride !== undefined && a.surchargeOverride !== null && Number(a.surchargeOverride) <= 0) {
        errors.push(`Pickup zone override #${i + 1}: Paid Transfer requires a surcharge greater than 0 THB`);
      }
      if (extra?.transferType === "PRIVATE" && a.privateTransferChargeOverride !== undefined && a.privateTransferChargeOverride !== null && Number(a.privateTransferChargeOverride) <= 0) {
        errors.push(`Pickup zone override #${i + 1}: Private Transfer requires a price greater than 0 THB`);
      }
    }
  }

  return errors;
};

export const formatMeetingPointEmailText = (snapshot: BookingTransferSnapshot): string => {
  if (snapshot.transferMode !== "NO_TRANSFER") return "";
  const mp = snapshot.meetingPoint;
  const lines: string[] = [
    "",
    "Transfer Option: No Transfer Needed (Own Transportation)",
  ];
  if (mp) {
    if (mp.name) lines.push(`Meeting Point: ${mp.name}`);
    if (mp.address) lines.push(`Address: ${mp.address}`);
    if (mp.googleMapsUrl) lines.push(`Google Maps: ${mp.googleMapsUrl}`);
    if (mp.latitude != null && mp.longitude != null) {
      lines.push(`GPS Coordinates: ${mp.latitude}, ${mp.longitude}`);
    }
  }
  return lines.join("\n");
};

export const formatMeetingPointEmailHtml = (snapshot: BookingTransferSnapshot): string => {
  if (snapshot.transferMode !== "NO_TRANSFER") return "";
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const mp = snapshot.meetingPoint;
  const parts: string[] = [
    `<div style="margin-top:16px;padding:16px;border:1px solid #d1e7ec;border-radius:12px;background:#f4fbfc;">`,
    `<p style="margin:0 0 8px 0;font-weight:700;color:#176779;">Transfer: No Transfer Needed (Own Transportation)</p>`,
  ];
  if (mp) {
    if (mp.name) {
      parts.push(`<p style="margin:4px 0;"><strong>Meeting Point:</strong> ${esc(mp.name)}</p>`);
    }
    if (mp.address) {
      parts.push(`<p style="margin:4px 0;"><strong>Address:</strong> ${esc(mp.address)}</p>`);
    }
    if (mp.latitude != null && mp.longitude != null) {
      parts.push(
        `<p style="margin:4px 0;"><strong>GPS Coordinates:</strong> ${mp.latitude}, ${mp.longitude}</p>`
      );
    }
    if (mp.googleMapsUrl && isValidGoogleMapsUrl(mp.googleMapsUrl)) {
      parts.push(
        `<p style="margin:12px 0 0 0;"><a href="${esc(mp.googleMapsUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:8px 14px;background:#176779;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Open Meeting Point in Google Maps</a></p>`
      );
    }
  }
  parts.push(`</div>`);
  return parts.join("");
};
