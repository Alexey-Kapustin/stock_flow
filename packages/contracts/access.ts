export const roleNames = ["merchant", "receiver", "picker", "packer", "supervisor"] as const;
export type Role = (typeof roleNames)[number];
export const warehouseId = "WH-MSK-01";
export const demoWarehouses = [warehouseId, "WH-TUL-01", "WH-KLG-01"];
export const apiClient = "stockflow-api";
export const webClient = "stockflow-web";
