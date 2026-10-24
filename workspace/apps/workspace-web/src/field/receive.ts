// Nhận phiếu chuyển thiết bị bằng QR — cùng quy tắc với web QLDA
// (addReceiveQr + receiveProjectShipmentV2): QR chưa quét khi xác nhận = thiếu.

export type ShipmentItem = {
  id: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  deviceQr: string;
  receivedFlag: boolean;
  inCondition?: string;
  exceptionType?: string;
};

export type Shipment = {
  id: string;
  shipmentCode: string;
  status: string;
  fromProjectName?: string;
  toProjectName?: string;
  fromHolderType?: string;
  assignedReceiverName?: string;
  note?: string;
  createdAt?: string;
  dispatchedAt?: string | null;
  items: ShipmentItem[];
};

export type Condition = "GOOD" | "MINOR_ISSUE" | "DAMAGED" | "MISSING";
export const CONDITIONS: { key: Condition; label: string }[] = [
  { key: "GOOD", label: "Tốt" },
  { key: "MINOR_ISSUE", label: "Lỗi nhẹ" },
  { key: "DAMAGED", label: "Hư hỏng" },
  { key: "MISSING", label: "Thiếu" },
];

const norm = (value: string) => String(value || "").trim().toLowerCase();

export type ScanResult = { status: "success" | "invalid" | "received" | "duplicate"; message: string; qr?: string };

export function scanQr(shipment: Shipment, scanned: Set<string>, raw: string): ScanResult {
  const qr = String(raw || "").trim();
  if (!qr) return { status: "invalid", message: "Chưa đọc được mã QR." };
  const matched = shipment.items.find((item) => norm(item.deviceQr) === norm(qr));
  if (!matched) return { status: "invalid", message: `QR ${qr} không thuộc phiếu ${shipment.shipmentCode}.` };
  if (matched.receivedFlag) return { status: "received", message: `QR ${qr} đã được xác nhận nhận trước đó.` };
  if (scanned.has(matched.deviceQr)) return { status: "duplicate", message: `Đã quét mã ${qr} trong phiếu này.` };
  return { status: "success", qr: matched.deviceQr, message: `Đã nhận QR ${matched.deviceQr} - ${matched.assetName || matched.assetCode || "thiết bị"}.` };
}

export function receivePayload(
  shipment: Shipment,
  scanned: Set<string>,
  conditions: Record<string, Condition>,
  notes: Record<string, string>,
) {
  return shipment.items
    .filter((item) => !item.receivedFlag)
    .map((item) => {
      const condition: Condition = scanned.has(item.deviceQr) ? conditions[item.id] || "GOOD" : "MISSING";
      return {
        shipmentItemId: item.id,
        assetId: item.assetId,
        deviceQr: item.deviceQr,
        inCondition: condition,
        exceptionType: condition === "MISSING" ? "MISSING" : condition === "DAMAGED" ? "DAMAGED_ON_ARRIVAL" : "",
        exceptionNote: notes[item.id] || (condition === "MISSING" ? "Chưa quét QR khi nhận" : ""),
      };
    });
}
